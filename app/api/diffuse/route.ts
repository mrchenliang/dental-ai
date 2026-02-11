import { NextRequest, NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";
// @ts-ignore - sharp types
import sharp from "sharp";
// @ts-ignore - replicate types
import Replicate from "replicate";

export const runtime = "nodejs";
export const maxDuration = 60;

interface DiffusionRequest {
  image: string; // base64 encoded image
  prompt?: string;
  strength?: number;
}

export async function POST(request: NextRequest) {
  try {
    const body: DiffusionRequest = await request.json();
    const { image, prompt = "enhance and improve this image with high quality details, better lighting, and professional photography style", strength = 0.75 } = body;

    if (!image) {
      return NextResponse.json(
        { error: "Image is required" },
        { status: 400 }
      );
    }

    // Check if GEMINI_API_KEY is set
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        {
          error: "GEMINI_API_KEY not configured. Please set it in your .env.local file.",
          instructions: "Get your API key from https://makersuite.google.com/app/apikey"
        },
        { status: 500 }
      );
    }

    // Extract base64 data (remove data URL prefix if present)
    const base64Data = image.includes(",") ? image.split(",")[1] : image;

    // Determine image format from the base64 data or default to png
    let mimeType = "image/png";
    if (image.startsWith("data:image/")) {
      const match = image.match(/data:image\/(\w+);base64/);
      if (match) {
        const format = match[1];
        mimeType = `image/${format === "jpeg" ? "jpeg" : format}`;
      }
    }

    // Basic image validation (client-side does face detection)
    try {
      // Convert base64 to buffer
      const imageBuffer = Buffer.from(base64Data, "base64");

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

      console.log("Image validation passed: Image is valid");
    } catch (validationError: any) {
      console.log("Image validation error:", validationError);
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

    const hasBraces = prompt.toLowerCase().includes("braces") || prompt.toLowerCase().includes("brace");

    // First, get a detailed description of the person in the image
    let personDescription = "";
    if (hasBraces || isDentalPrompt) {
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
          console.log("Person description:", personDescription);
        }
      } catch (err) {
        console.log("Failed to get person description:", err);
      }
    }

    const enhancementPrompt = isDentalPrompt
      ? `Create a detailed image generation prompt for dental treatment visualization.

${personDescription ? `Person description: ${personDescription}\n\n` : ""}

Treatment request: ${prompt}

${hasBraces ? `CRITICAL: The image MUST show clear ceramic braces or metal braces on the teeth. The braces should have:
- Small brackets attached to the front of each tooth (top and bottom rows)
- A thin wire connecting all the brackets
- The braces should be clearly visible when the person smiles
- The braces should look realistic and natural

` : ""}Create a direct image generation prompt that describes:
1. The exact same person from the original image${personDescription ? ` (${personDescription.substring(0, 200)})` : ""}
2. ${hasBraces ? "WITH CLEAR CERAMIC BRACES ON THEIR TEETH. The braces have brackets on each tooth connected by a wire. The braces are clearly visible." : `The requested dental treatment: ${prompt}`}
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
      throw new Error(`Gemini API error: ${errorText}`);
    }

    const geminiData = await geminiResponse.json();
    let enhancedDescription = geminiData.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!enhancedDescription) {
      throw new Error("Failed to get enhancement description from Gemini");
    }

    // For braces, make the prompt extremely explicit and direct
    if (hasBraces) {
      // Enhance the description to explicitly include braces
      // Keep the person description but add explicit braces details
      const bracesDetails = ` The person is smiling and their teeth clearly show CERAMIC BRACES or METAL BRACES. Each tooth has a small bracket attached to the front of it. The brackets are connected by a thin wire running across all teeth. The braces are clearly visible on both the top and bottom rows of teeth. The braces are the most prominent and visible feature when looking at the teeth.`;

      // Check if description already mentions braces, if not add it prominently
      if (!enhancedDescription.toLowerCase().includes("braces") && !enhancedDescription.toLowerCase().includes("bracket")) {
        enhancedDescription = `A realistic photograph of a person smiling, showing their teeth with CLEAR CERAMIC BRACES or METAL BRACES. The braces have small brackets attached to each tooth (top and bottom rows), connected by a thin wire. ${enhancedDescription}${bracesDetails}`;
      } else {
        // Add more explicit braces details even if mentioned
        enhancedDescription = enhancedDescription + bracesDetails;
      }

      console.log("Final braces prompt:", enhancedDescription.substring(0, 300) + "...");
    }

    // Use Replicate for image-to-image generation (supports modifying existing images)
    const replicateApiToken = process.env.REPLICATE_API_TOKEN;

    if (replicateApiToken) {
      try {
        const replicate = new Replicate({
          auth: replicateApiToken,
        });

        // Use an image-to-image model that can modify the existing photo
        // Stable Diffusion img2img can modify existing images (perfect for adding braces)
        const imageDataUrl = `data:${mimeType};base64,${base64Data}`;

        // Create prompt for image modification
        let finalPrompt = enhancedDescription;
        if (hasBraces) {
          finalPrompt = `${enhancedDescription} Clear ceramic braces with brackets and wires visible on teeth.`;
        }

        console.log("Calling Replicate API (img2img) with prompt:", finalPrompt.substring(0, 200));
        console.log("Using image-to-image model to modify existing photo");

        // Use Stable Diffusion img2img for image-to-image transformation
        // This model can modify existing images (perfect for adding braces)
        const output = await replicate.run(
          "stability-ai/stable-diffusion-img2img:15a3689ee13b0d2616e98820eca31d4c3abcd36672df6afce5cb6feb1d66087d",
          {
            input: {
              image: imageDataUrl,
              prompt: finalPrompt.substring(0, 500),
              num_outputs: 1,
              guidance_scale: hasBraces ? 9.0 : 7.5,
              num_inference_steps: 30,
              strength: hasBraces ? 0.8 : (strength || 0.75), // Higher strength for braces
            },
          }
        );

        console.log("Replicate API output type:", typeof output);
        console.log("Replicate API output:", JSON.stringify(output, null, 2));

        // Handle different output formats from Replicate
        let generatedImageUrl: string | null = null;

        if (Array.isArray(output) && output.length > 0) {
          // If output is an array of URLs
          generatedImageUrl = output[0];
        } else if (typeof output === "string") {
          // If output is a single URL string
          generatedImageUrl = output;
        } else if (output && typeof output === "object" && "url" in output) {
          // If output is an object with a url property
          generatedImageUrl = (output as any).url;
        } else if (output && typeof output === "object" && "image" in output) {
          // If output is an object with an image property
          generatedImageUrl = (output as any).image;
        }

        if (generatedImageUrl) {
          console.log("Generated image URL:", generatedImageUrl);
          return NextResponse.json({
            success: true,
            output: [generatedImageUrl],
            status: "completed",
            description: enhancedDescription,
          });
        } else {
          console.error("Unexpected output format from Replicate:", output);
        }
      } catch (replicateError: any) {
        console.error("Replicate API error:", replicateError);
        // Fall through to return original image
      }
    } else {
      console.log("REPLICATE_API_TOKEN not set. Add REPLICATE_API_TOKEN to .env.local for image generation.");
    }

    // Fallback: Use Gemini's analysis to enhance the original image description
    // For now, return the original image with the enhancement description
    // In production, you might want to use a different image generation service
    // or implement client-side image processing based on the description
    return NextResponse.json({
      success: true,
      output: [image], // Return original image as fallback
      description: enhancedDescription,
      status: "completed",
      note: "Image analyzed and enhancement description generated. For actual image generation, Imagen API access or additional image processing is required.",
    });
  } catch (error) {
    console.error("Gemini API error:", error);
    return NextResponse.json(
      {
        error: "Failed to process image",
        details: error instanceof Error ? error.message : "Unknown error"
      },
      { status: 500 }
    );
  }
}
