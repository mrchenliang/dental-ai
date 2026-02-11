import { NextRequest, NextResponse } from "next/server";
// @ts-ignore - sharp types
import sharp from "sharp";
// @ts-ignore - replicate types
import Replicate from "replicate";

export const runtime = "nodejs";
export const maxDuration = 60;

interface DiffusionRequest {
  image?: string; // base64 encoded image (data URL or raw base64)
  imageUrl?: string; // remote image URL (server will fetch)
  prompt?: string;
  strength?: number;
}

export async function POST(request: NextRequest) {
  try {
    const isDev = process.env.NODE_ENV !== "production";
    const body: DiffusionRequest = await request.json();
    const {
      image,
      imageUrl,
      prompt = "enhance and improve this image with high quality details, better lighting, and professional photography style",
      strength = 0.75
    } = body;

    if (!image && !imageUrl) {
      return NextResponse.json(
        { error: "Image is required (provide either `image` base64 or `imageUrl`)." },
        { status: 400 }
      );
    }

    let imageBuffer: Buffer;
    let mimeType = "image/png";
    let base64Data: string;

    if (imageUrl) {
      // Fetch remote image on server (bypasses browser CORS issues)
      let parsed: URL;
      try {
        parsed = new URL(imageUrl);
      } catch {
        return NextResponse.json({ error: "Invalid imageUrl." }, { status: 400 });
      }

      if (parsed.protocol !== "https:") {
        return NextResponse.json({ error: "imageUrl must be https:// for safety." }, { status: 400 });
      }

      const res = await fetch(imageUrl, { redirect: "follow" });
      if (!res.ok) {
        return NextResponse.json(
          { error: `Failed to fetch imageUrl (HTTP ${res.status}).` },
          { status: 400 }
        );
      }

      const ct = res.headers.get("content-type") || "";
      if (!ct.startsWith("image/")) {
        return NextResponse.json(
          { error: `imageUrl must point to an image. Received content-type: ${ct || "unknown"}` },
          { status: 400 }
        );
      }

      const arr = await res.arrayBuffer();
      imageBuffer = Buffer.from(arr);
      // Prefer header mime type; sharp will validate later
      mimeType = ct.split(";")[0] || mimeType;
      base64Data = imageBuffer.toString("base64");
    } else {
      const imageStr = image as string;
      // Extract base64 data (remove data URL prefix if present)
      base64Data = imageStr.includes(",") ? imageStr.split(",")[1] : imageStr;

      // Determine image format from the base64 data or default to png
      if (imageStr.startsWith("data:image/")) {
        const match = imageStr.match(/data:image\/(\w+);base64/);
        if (match) {
          const format = match[1];
          mimeType = `image/${format === "jpeg" ? "jpeg" : format}`;
        }
      }

      imageBuffer = Buffer.from(base64Data, "base64");
    }

    // Basic image validation (client-side does face detection)
    try {
      // Get image metadata using sharp
      const metadata = await sharp(imageBuffer).metadata();

      // Basic validation: Check if image is valid and has reasonable dimensions
      if (!metadata.width || !metadata.height) {
        return NextResponse.json(
          {
            error: "Invalid image. Please upload a valid image file.",
            validationFailed: true,
            details: "Could not read image dimensions."
          },
          { status: 400 }
        );
      }

      // Check minimum dimensions
      if (metadata.width < 200 || metadata.height < 200) {
        return NextResponse.json(
          {
            error: "Invalid image. Please upload a larger image (minimum 200x200 pixels).",
            validationFailed: true,
            details: "Image is too small."
          },
          { status: 400 }
        );
      }

      // If mimeType was unknown/incorrect, derive from sharp
      if (metadata.format) {
        const fmt = metadata.format.toLowerCase();
        if (fmt === "jpeg" || fmt === "jpg") mimeType = "image/jpeg";
        else if (fmt === "png") mimeType = "image/png";
        else if (fmt === "webp") mimeType = "image/webp";
      }

      // Store the TRUE original dimensions (for resizing back after generation)
      var trueWidth = metadata.width;
      var trueHeight = metadata.height;

      // Seedream requires minimum 1024 per side — scale up for the API call only
      var modelWidth = trueWidth;
      var modelHeight = trueHeight;
      if (modelWidth < 1024 || modelHeight < 1024) {
        const scale = Math.max(1024 / modelWidth, 1024 / modelHeight);
        modelWidth = Math.round(modelWidth * scale);
        modelHeight = Math.round(modelHeight * scale);
      }

      if (isDev) console.log("Image validation passed:", `original=${trueWidth}x${trueHeight}`, `model=${modelWidth}x${modelHeight}`);
    } catch (validationError: any) {
      if (isDev) console.log("Image validation error:", validationError);
      return NextResponse.json(
        {
          error: "Failed to validate image.",
          validationFailed: true,
          details: validationError.message
        },
        { status: 400 }
      );
    }

    // Put the dental instruction FIRST so it doesn't get truncated.
    // Keep constraints short — the negative prompt handles most exclusions.
    const finalPrompt = [
      `${prompt}.`,
      "Edit ONLY the teeth and mouth area. Keep the rest of the photo pixel-identical: same person, face, pose, expression, hair, skin, clothing, background, lighting, camera angle, orientation, framing, and dimensions.",
      "The result must look like a real photograph, not AI-generated.",
    ].join(" ");

    // Use Replicate for image-to-image generation (supports modifying existing images)
    const replicateApiToken = process.env.REPLICATE_API_TOKEN;

    if (!replicateApiToken) {
      return NextResponse.json(
        {
          error: "REPLICATE_API_TOKEN not configured. Set it in your environment variables to enable image generation.",
        },
        { status: 500 }
      );
    }

    try {
      // Step 1: Upload image to Replicate's file hosting so we get a stable URL
      // (data URIs can be too large and the SDK mangles array inputs)
      let hostedImageUrl: string;

      if (imageUrl) {
        // Already a URL — use it directly
        hostedImageUrl = imageUrl;
      } else {
        // Upload base64 image to Replicate's file hosting
        const uploadRes = await fetch("https://api.replicate.com/v1/files", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${replicateApiToken}`,
            "Content-Type": `${mimeType}`,
          },
          body: new Uint8Array(imageBuffer),
        });

        if (!uploadRes.ok) {
          const uploadErr = await uploadRes.text();
          console.error("Replicate file upload error:", uploadErr);
          return NextResponse.json(
            { error: "Failed to upload image to Replicate.", details: uploadErr },
            { status: 502 }
          );
        }

        const uploadData = await uploadRes.json();
        hostedImageUrl = uploadData.urls?.get || uploadData.url;
        if (isDev) console.log("Uploaded image to Replicate:", hostedImageUrl);
      }

      // Step 2: Create a prediction using the raw Replicate HTTP API
      // (bypasses the Node SDK which unwraps single-element arrays)
      const replicateModel = "bytedance/seedream-4.5";

      if (isDev) {
        console.log(`Calling Replicate API (${replicateModel}) with prompt:`, finalPrompt.substring(0, 200));
      }

      const predictionRes = await fetch(
        `https://api.replicate.com/v1/models/${replicateModel}/predictions`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${replicateApiToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            input: {
              size: "4K",
              width: modelWidth,
              height: modelHeight,
              prompt: finalPrompt.substring(0, 2000),
              negative_prompt:
                "rotated image, flipped image, mirrored image, cropped differently, zoomed in, zoomed out, different framing, different orientation, different aspect ratio, different dimensions, changing the person's identity, altering facial structure, changing eye color, changing hair color or style, changing skin tone or texture, changing clothing, changing background, changing pose, changing camera angle, changing lighting, changing expression, warping, distortion, extra faces, extra limbs, blurry, low quality, cartoon, painting, illustration, anime, 3D render, artificial look, plastic skin, different person, aged, younger, makeup changes, jewelry changes, accessory changes",
              max_images: 1,
              image_input: [hostedImageUrl],
              sequential_image_generation: "disabled",
            },
          }),
        }
      );

      if (!predictionRes.ok) {
        const errBody = await predictionRes.text();
        console.error("Replicate prediction create error:", errBody);
        return NextResponse.json(
          { error: "Image generation failed via Replicate.", details: errBody },
          { status: 502 }
        );
      }

      let prediction = await predictionRes.json();
      if (isDev) console.log("Prediction created:", prediction.id, prediction.status);

      // Step 3: Poll until the prediction completes
      const getUrl = prediction.urls?.get || `https://api.replicate.com/v1/predictions/${prediction.id}`;
      const maxPolls = 60; // up to ~60 seconds
      for (let i = 0; i < maxPolls; i++) {
        if (prediction.status === "succeeded" || prediction.status === "failed" || prediction.status === "canceled") {
          break;
        }
        await new Promise((r) => setTimeout(r, 1000));
        const pollRes = await fetch(getUrl, {
          headers: { Authorization: `Bearer ${replicateApiToken}` },
        });
        prediction = await pollRes.json();
        if (isDev && i % 5 === 0) console.log(`Poll ${i}: ${prediction.status}`);
      }

      if (prediction.status !== "succeeded") {
        console.error("Prediction failed:", prediction.error || prediction.status);
        return NextResponse.json(
          { error: "Image generation failed.", details: prediction.error || prediction.status },
          { status: 502 }
        );
      }

      // Step 4: Extract generated image URL from output
      let generatedImageUrl: string | null = null;
      const output = prediction.output;
      if (Array.isArray(output) && output.length > 0) generatedImageUrl = output[0];
      else if (typeof output === "string") generatedImageUrl = output;
      else if (output && typeof output === "object" && "url" in output) generatedImageUrl = (output as any).url;

      if (!generatedImageUrl) {
        console.error("Unexpected output format from Replicate:", output);
        return NextResponse.json(
          { error: "Image generation failed: unexpected output format from Replicate." },
          { status: 502 }
        );
      }

      if (isDev) console.log("Generated image URL:", generatedImageUrl);

      // Step 5: Resize the output back to the exact original dimensions
      // (the model may have produced a larger image due to the 1024 minimum)
      const genRes = await fetch(generatedImageUrl);
      if (!genRes.ok) {
        return NextResponse.json(
          { error: "Failed to fetch generated image for resizing." },
          { status: 502 }
        );
      }
      const genBuffer = Buffer.from(await genRes.arrayBuffer());
      const resizedBuffer = await sharp(genBuffer)
        .resize(trueWidth, trueHeight, { fit: "fill" })
        .toFormat("png")
        .toBuffer();

      const resizedBase64 = `data:image/png;base64,${resizedBuffer.toString("base64")}`;
      if (isDev) console.log(`Resized output from model size back to ${trueWidth}x${trueHeight}`);

      return NextResponse.json({
        success: true,
        output: [resizedBase64],
        status: "completed",
        inputImage: isDev ? hostedImageUrl : undefined,
      });
    } catch (replicateError: any) {
      console.error("Replicate API error:", replicateError);
      return NextResponse.json(
        {
          error: "Image generation failed via Replicate.",
          details: replicateError?.message || "Unknown Replicate error",
        },
        { status: 502 }
      );
    }
  } catch (error) {
    console.error("Diffuse API error:", error);
    return NextResponse.json(
      {
        error: "Failed to process image",
        details: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}
