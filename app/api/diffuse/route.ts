import { NextRequest, NextResponse } from "next/server";
// @ts-ignore - sharp types
import sharp from "sharp";

export const runtime = "nodejs";
export const maxDuration = 10; // Vercel Hobby-friendly — returns quickly

interface DiffusionRequest {
  image?: string;
  imageUrl?: string;
  prompt?: string;
  strength?: number;
  apiKey?: string;
}

export async function POST(request: NextRequest) {
  try {
    const isDev = process.env.NODE_ENV !== "production";
    const body: DiffusionRequest = await request.json();
    const {
      image,
      imageUrl,
      prompt = "enhance and improve this image with high quality details, better lighting, and professional photography style",
      strength = 0.75,
      apiKey,
    } = body;

    if (!image && !imageUrl) {
      return NextResponse.json(
        { error: "Image is required (provide either `image` base64 or `imageUrl`)." },
        { status: 400 }
      );
    }

    // User-provided key takes priority; fall back to server env var
    const replicateApiToken = apiKey?.trim() || process.env.REPLICATE_API_TOKEN;
    if (!replicateApiToken) {
      return NextResponse.json(
        { error: "Please provide your Replicate API key." },
        { status: 400 }
      );
    }

    let imageBuffer: Buffer;
    let mimeType = "image/png";
    let base64Data: string;

    if (imageUrl) {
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
        return NextResponse.json({ error: `Failed to fetch imageUrl (HTTP ${res.status}).` }, { status: 400 });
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
      mimeType = ct.split(";")[0] || mimeType;
      base64Data = imageBuffer.toString("base64");
    } else {
      const imageStr = image as string;
      base64Data = imageStr.includes(",") ? imageStr.split(",")[1] : imageStr;
      if (imageStr.startsWith("data:image/")) {
        const match = imageStr.match(/data:image\/(\w+);base64/);
        if (match) {
          const format = match[1];
          mimeType = `image/${format === "jpeg" ? "jpeg" : format}`;
        }
      }
      imageBuffer = Buffer.from(base64Data, "base64");
    }

    // Validate image with sharp
    const metadata = await sharp(imageBuffer).metadata();
    if (!metadata.width || !metadata.height) {
      return NextResponse.json(
        { error: "Invalid image. Please upload a valid image file.", validationFailed: true },
        { status: 400 }
      );
    }
    if (metadata.width < 200 || metadata.height < 200) {
      return NextResponse.json(
        { error: "Image too small (minimum 200x200).", validationFailed: true },
        { status: 400 }
      );
    }

    if (metadata.format) {
      const fmt = metadata.format.toLowerCase();
      if (fmt === "jpeg" || fmt === "jpg") mimeType = "image/jpeg";
      else if (fmt === "png") mimeType = "image/png";
      else if (fmt === "webp") mimeType = "image/webp";
    }

    const trueWidth = metadata.width;
    const trueHeight = metadata.height;
    let modelWidth = trueWidth;
    let modelHeight = trueHeight;
    if (modelWidth < 1024 || modelHeight < 1024) {
      const scale = Math.max(1024 / modelWidth, 1024 / modelHeight);
      modelWidth = Math.round(modelWidth * scale);
      modelHeight = Math.round(modelHeight * scale);
    }

    if (isDev) console.log("Image validated:", `${trueWidth}x${trueHeight}`, `model=${modelWidth}x${modelHeight}`);

    // Build prompt
    const finalPrompt = [
      `${prompt}.`,
      "Edit ONLY the teeth and mouth area. Keep the rest of the photo pixel-identical: same person, face, pose, expression, hair, skin, clothing, background, lighting, camera angle, orientation, framing, and dimensions.",
      "The result must look like a real photograph, not AI-generated.",
    ].join(" ");

    // Upload image to Replicate if needed
    let hostedImageUrl: string;
    if (imageUrl) {
      hostedImageUrl = imageUrl;
    } else {
      const uploadRes = await fetch("https://api.replicate.com/v1/files", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${replicateApiToken}`,
          "Content-Type": mimeType,
        },
        body: new Uint8Array(imageBuffer),
      });
      if (!uploadRes.ok) {
        const uploadErr = await uploadRes.text();
        console.error("Replicate file upload error:", uploadErr);
        return NextResponse.json({ error: "Failed to upload image to Replicate.", details: uploadErr }, { status: 502 });
      }
      const uploadData = await uploadRes.json();
      hostedImageUrl = uploadData.urls?.get || uploadData.url;
      if (isDev) console.log("Uploaded to Replicate:", hostedImageUrl);
    }

    // Create prediction (fire-and-forget — client will poll)
    const replicateModel = "bytedance/seedream-4.5";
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
      return NextResponse.json({ error: "Image generation failed via Replicate.", details: errBody }, { status: 502 });
    }

    const prediction = await predictionRes.json();
    if (isDev) console.log("Prediction created:", prediction.id, prediction.status);

    // Return immediately with prediction ID — client polls /api/diffuse/status
    return NextResponse.json({
      predictionId: prediction.id,
      status: prediction.status,
      trueWidth,
      trueHeight,
    });
  } catch (error) {
    console.error("Diffuse API error:", error);
    return NextResponse.json(
      { error: "Failed to process image", details: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
