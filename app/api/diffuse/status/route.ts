import { NextRequest, NextResponse } from "next/server";
// @ts-ignore - sharp types
import sharp from "sharp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10; // Vercel Hobby-friendly

export async function GET(request: NextRequest) {
  try {
    const isDev = process.env.NODE_ENV !== "production";
    const { searchParams } = new URL(request.url);
    const predictionId = searchParams.get("id");
    const apiKey = searchParams.get("apiKey");
    const trueWidth = parseInt(searchParams.get("w") || "0", 10);
    const trueHeight = parseInt(searchParams.get("h") || "0", 10);

    if (!predictionId) {
      return NextResponse.json({ error: "Missing prediction id." }, { status: 400 });
    }

    const replicateApiToken = apiKey?.trim() || process.env.REPLICATE_API_TOKEN;
    if (!replicateApiToken) {
      return NextResponse.json({ error: "Missing API key." }, { status: 400 });
    }

    // Poll the prediction
    const pollRes = await fetch(
      `https://api.replicate.com/v1/predictions/${predictionId}`,
      { headers: { Authorization: `Bearer ${replicateApiToken}` } }
    );

    if (!pollRes.ok) {
      const errBody = await pollRes.text();
      return NextResponse.json({ error: "Failed to check prediction status.", details: errBody }, { status: 502 });
    }

    const prediction = await pollRes.json();
    if (isDev) console.log(`Poll ${predictionId}: ${prediction.status}`);

    // Still running — tell client to keep polling
    if (prediction.status !== "succeeded" && prediction.status !== "failed" && prediction.status !== "canceled") {
      return NextResponse.json({
        status: prediction.status, // "starting" | "processing"
        predictionId,
      });
    }

    // Failed
    if (prediction.status !== "succeeded") {
      return NextResponse.json(
        { status: "failed", error: prediction.error || "Image generation failed." },
        { status: 502 }
      );
    }

    // Succeeded — extract output URL
    let generatedImageUrl: string | null = null;
    const output = prediction.output;
    if (Array.isArray(output) && output.length > 0) generatedImageUrl = output[0];
    else if (typeof output === "string") generatedImageUrl = output;
    else if (output && typeof output === "object" && "url" in output) generatedImageUrl = (output as any).url;

    if (!generatedImageUrl) {
      return NextResponse.json(
        { status: "failed", error: "Unexpected output format from Replicate." },
        { status: 502 }
      );
    }

    // Resize back to original dimensions if needed
    if (trueWidth > 0 && trueHeight > 0) {
      try {
        const genRes = await fetch(generatedImageUrl);
        if (genRes.ok) {
          const genBuffer = Buffer.from(await genRes.arrayBuffer());
          const genMeta = await sharp(genBuffer).metadata();

          // Only resize if the output dimensions differ from original
          if (genMeta.width !== trueWidth || genMeta.height !== trueHeight) {
            const resizedBuffer = await sharp(genBuffer)
              .resize(trueWidth, trueHeight, { fit: "fill" })
              .toFormat("png")
              .toBuffer();
            const resizedBase64 = `data:image/png;base64,${resizedBuffer.toString("base64")}`;
            if (isDev) console.log(`Resized ${genMeta.width}x${genMeta.height} -> ${trueWidth}x${trueHeight}`);
            return NextResponse.json({
              status: "succeeded",
              output: [resizedBase64],
            });
          }
        }
      } catch (resizeErr) {
        if (isDev) console.error("Resize error, returning original URL:", resizeErr);
      }
    }

    // No resize needed (or resize failed) — return the URL directly
    return NextResponse.json({
      status: "succeeded",
      output: [generatedImageUrl],
    });
  } catch (error) {
    console.error("Status API error:", error);
    return NextResponse.json(
      { error: "Failed to check status", details: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
