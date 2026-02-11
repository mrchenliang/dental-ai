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

    // Gemini is optional: if it's missing or rate-limited, we still generate via Replicate using a fallback prompt.
    const apiKey = process.env.GEMINI_API_KEY;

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

      if (isDev) console.log("Image validation passed: Image is valid");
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

    // Use single model for processing
    const processingModel = "gemini-2.5-flash";

    // Create dental-focused enhancement prompt
    const isDentalPrompt = prompt.toLowerCase().includes("braces") ||
      prompt.toLowerCase().includes("teeth") ||
      prompt.toLowerCase().includes("smile") ||
      prompt.toLowerCase().includes("dental") ||
      prompt.toLowerCase().includes("gap") ||
      prompt.toLowerCase().includes("whiten") ||
      prompt.toLowerCase().includes("straighten") ||
      prompt.toLowerCase().includes("treatment");

    // Do not inject braces-specific prompt content; keep generation flexible.
    let warning: string | undefined;

    const fallbackEnhancedDescription = isDentalPrompt
      ? `A realistic photo of the same person from the input image, smiling and showing teeth. Apply the requested dental treatment: ${prompt}. Keep the person's identity, facial features, pose, camera angle, and lighting consistent with the input. High-quality professional dental photography.`
      : `A realistic photo of the same subject as the input image. Apply: ${prompt}. Keep composition and identity consistent. High-quality photo, sharp, well-lit.`;

    // First, get a detailed description of the person in the image
    let personDescription = "";
    if (isDentalPrompt && apiKey) {
      try {
        const personAnalysisPrompt = `Analyze this image and describe the person in detail: their face shape, skin tone, hair color and style, eye color, age, gender, facial features, and most importantly - describe their current teeth and smile in detail. Be very specific about their appearance so an image generation model can recreate a similar-looking person.`;

        const personResponse = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${processingModel}:generateContent?key=${apiKey}`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      inlineData: {
                        data: base64Data,
                        mimeType: mimeType,
                      },
                    },
                    {
                      text: personAnalysisPrompt,
                    },
                  ],
                },
              ],
            }),
          }
        );

        if (personResponse.ok) {
          const personData = await personResponse.json();
          personDescription = personData.candidates?.[0]?.content?.parts?.[0]?.text || "";
          if (isDev) console.log("Person description:", personDescription);
        }
      } catch (err) {
        if (isDev) console.log("Failed to get person description:", err);
      }
    }

    const enhancementPrompt = isDentalPrompt
      ? `Create a detailed image generation prompt for dental treatment visualization.

${personDescription ? `Person description: ${personDescription}\n\n` : ""}

Treatment request: ${prompt}

Create a direct image generation prompt that describes:
1. The exact same person from the original image${personDescription ? ` (${personDescription.substring(0, 200)})` : ""}
2. The requested dental treatment: ${prompt}
3. Same facial expression, angle, and lighting as the original
4. Professional dental photography quality

Output ONLY the image generation prompt, starting with "A photo of..." or "A realistic photograph of..."`
      : `You are an expert image enhancement AI. Analyze this image and create a detailed, high-quality prompt that describes how to enhance it. Focus on:
1. Improving image quality, sharpness, and clarity
2. Enhancing colors, contrast, and lighting
3. Better composition and framing
4. Professional photography style improvements
5. Removing any imperfections while maintaining the original subject

Original enhancement request: ${prompt}

Provide a detailed enhancement description that could be used to recreate this image in an improved version. Be specific about visual improvements.`;

    let enhancedDescription: string = fallbackEnhancedDescription;

    if (apiKey) {
      try {
        const geminiResponse = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${processingModel}:generateContent?key=${apiKey}`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      inlineData: {
                        data: base64Data,
                        mimeType: mimeType,
                      },
                    },
                    {
                      text: enhancementPrompt,
                    },
                  ],
                },
              ],
            }),
          }
        );

        if (!geminiResponse.ok) {
          const errorText = await geminiResponse.text();
          // Common: free-tier quota / rate limiting
          if (geminiResponse.status === 429 || errorText.includes("RESOURCE_EXHAUSTED")) {
            warning = "Gemini rate-limited (quota exceeded). Using fallback prompt and continuing with Replicate.";
            if (isDev) console.warn(warning);
          } else {
            warning = `Gemini prompt generation failed (${geminiResponse.status}). Using fallback prompt and continuing with Replicate.`;
            if (isDev) console.warn(warning, errorText);
          }
        } else {
          const geminiData = await geminiResponse.json();
          const maybePrompt = geminiData.candidates?.[0]?.content?.parts?.[0]?.text;
          if (maybePrompt) enhancedDescription = maybePrompt;
          else {
            warning = "Gemini returned no prompt. Using fallback prompt and continuing with Replicate.";
            if (isDev) console.warn(warning);
          }
        }
      } catch (err: any) {
        warning = `Gemini request failed (${err?.message || "unknown"}). Using fallback prompt and continuing with Replicate.`;
        if (isDev) console.warn(warning);
      }
    } else {
      warning = "GEMINI_API_KEY not set. Using fallback prompt and continuing with Replicate.";
      if (isDev) console.warn(warning);
    }

    // No braces-specific prompt injection.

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
      const replicate = new Replicate({
        auth: replicateApiToken,
      });

      // Replicate model (user-requested)
      const replicateModel = "minimax/image-01";

      // Some Replicate models accept `data:` URLs, others require a hosted URL.
      // We'll try uploading the image to Replicate Files first, and fall back to a `data:` URL if upload fails.
      const imageDataUrl = `data:${mimeType};base64,${base64Data}`;
      let replicateInputImage: string = imageDataUrl;

      try {
        const form = new FormData();
        form.append(
          "file",
          new Blob([new Uint8Array(imageBuffer)], { type: mimeType }),
          `upload.${mimeType === "image/jpeg" ? "jpg" : mimeType.split("/")[1] || "png"}`
        );

        const uploadRes = await fetch("https://api.replicate.com/v1/files", {
          method: "POST",
          headers: {
            Authorization: `Token ${replicateApiToken}`,
          },
          body: form,
        });

        if (uploadRes.ok) {
          const fileData: any = await uploadRes.json();
          const uploadedUrl =
            fileData?.urls?.get ||
            fileData?.urls?.download ||
            fileData?.url;

          if (uploadedUrl) {
            replicateInputImage = uploadedUrl;
            if (isDev) console.log("Uploaded image to Replicate Files:", uploadedUrl);
          } else {
            if (isDev) console.warn("Replicate file upload succeeded but returned no URL, using data URL.");
          }
        } else {
          if (isDev) console.warn("Replicate file upload failed, using data URL:", await uploadRes.text());
        }
      } catch (uploadErr: any) {
        if (isDev) console.warn("Replicate file upload errored, using data URL:", uploadErr?.message || uploadErr);
      }

      const finalPrompt = enhancedDescription;

      if (isDev) {
        console.log(`Calling Replicate API (${replicateModel}) with prompt:`, finalPrompt.substring(0, 200));
      }

      // NOTE: minimax/image-01 input schema may differ. We pass a minimal, commonly-supported shape:
      // - prompt: what to generate/edit
      // - image: the uploaded image as data URL (if the model supports image-conditioned generation/editing)
      const output = await replicate.run(replicateModel, {
        input: {
          prompt: finalPrompt.substring(0, 800),
          image: replicateInputImage,
        },
      });

      let generatedImageUrl: string | null = null;
      if (Array.isArray(output) && output.length > 0) generatedImageUrl = output[0];
      else if (typeof output === "string") generatedImageUrl = output;
      else if (output && typeof output === "object" && "url" in output) generatedImageUrl = (output as any).url;
      else if (output && typeof output === "object" && "image" in output) generatedImageUrl = (output as any).image;

      if (!generatedImageUrl) {
        console.error("Unexpected output format from Replicate:", output);
        return NextResponse.json(
          { error: "Image generation failed: unexpected output format from Replicate." },
          { status: 502 }
        );
      }

      if (isDev) console.log("Generated image URL:", generatedImageUrl);

      return NextResponse.json({
        success: true,
        output: [generatedImageUrl],
        status: "completed",
        description: enhancedDescription,
        inputImage: isDev ? replicateInputImage : undefined,
        ...(warning ? { warning } : {}),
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
