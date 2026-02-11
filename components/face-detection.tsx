"use client";

import { useEffect, useRef, useState } from "react";
// IMPORTANT: do not import `@vladmandic/face-api` at module scope.
// Next may evaluate this file during SSR bundling, and face-api can crash in that environment.
// We'll lazy-load it in the browser instead.

interface FaceDetectionResult {
  hasFace: boolean;
  hasOpenMouth: boolean;
  isValid: boolean;
  error?: string;
}

export function useFaceDetection(imageUrl: string | null): {
  result: FaceDetectionResult | null;
  isLoading: boolean;
  detect: () => Promise<FaceDetectionResult>;
} {
  const [result, setResult] = useState<FaceDetectionResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const modelsLoaded = useRef(false);
  const faceapiRef = useRef<any>(null);
  const currentImageUrl = useRef<string | null>(null);

  useEffect(() => {
    // Load models once
    const loadModels = async () => {
      if (modelsLoaded.current) return;

      try {
        setIsLoading(true);
        const faceapi = await import("@vladmandic/face-api");
        faceapiRef.current = faceapi;

        // Load models from CDN (free, no cost)
        const MODEL_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model";

        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
          faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
        ]);

        modelsLoaded.current = true;
        console.log("Face detection models loaded");
      } catch (error) {
        console.error("Failed to load face detection models:", error);
        modelsLoaded.current = false;
      } finally {
        setIsLoading(false);
      }
    };

    loadModels();
  }, []);

  // Update current image URL
  useEffect(() => {
    currentImageUrl.current = imageUrl;
    // Reset result when image changes
    if (imageUrl) {
      setResult(null);
    }
  }, [imageUrl]);

  const detect = async (): Promise<FaceDetectionResult> => {
    const url = currentImageUrl.current || imageUrl;

    if (!url || !modelsLoaded.current || !faceapiRef.current) {
      const errorResult = {
        hasFace: false,
        hasOpenMouth: false,
        isValid: false,
        error: !url
          ? "No image provided"
          : modelsLoaded.current
            ? "Face detection is not ready yet"
            : "Models still loading...",
      };
      setResult(errorResult);
      return errorResult;
    }

    setIsLoading(true);

    try {
      const faceapi = faceapiRef.current;
      const img = await faceapi.fetchImage(url);
      const detections = await faceapi
        .detectAllFaces(img, new faceapi.TinyFaceDetectorOptions())
        .withFaceLandmarks();

      if (detections.length === 0) {
        setResult({
          hasFace: false,
          hasOpenMouth: false,
          isValid: false,
          error: "No face detected",
        });
        return {
          hasFace: false,
          hasOpenMouth: false,
          isValid: false,
          error: "No face detected",
        };
      }

      // Check if mouth is open using facial landmarks
      let hasOpenMouth = false;

      for (const detection of detections) {
        if (detection.landmarks) {
          const landmarks = detection.landmarks;

          if (landmarks.positions && landmarks.positions.length >= 68) {
            const mouthPoints = landmarks.positions.slice(48, 68);

            // Calculate mouth opening
            const upperLipY = (mouthPoints[3].y + mouthPoints[14].y + mouthPoints[15].y) / 3;
            const lowerLipY = (mouthPoints[9].y + mouthPoints[18].y + mouthPoints[19].y) / 3;
            const mouthOpening = Math.abs(lowerLipY - upperLipY);

            // Calculate mouth width for normalization
            const mouthLeft = mouthPoints[0].x;
            const mouthRight = mouthPoints[6].x;
            const mouthWidth = Math.abs(mouthRight - mouthLeft);
            const normalizedOpening = mouthOpening / mouthWidth;

            // Threshold: if normalized opening is above 0.15, mouth is likely open
            if (normalizedOpening > 0.15) {
              hasOpenMouth = true;
              break;
            }
          }
        }
      }

      const detectionResult: FaceDetectionResult = {
        hasFace: true,
        hasOpenMouth,
        isValid: hasOpenMouth,
        error: hasOpenMouth ? undefined : "Mouth appears to be closed",
      };

      setResult(detectionResult);
      return detectionResult;
    } catch (error: any) {
      const errorResult: FaceDetectionResult = {
        hasFace: false,
        hasOpenMouth: false,
        isValid: false,
        error: error.message || "Face detection failed",
      };
      setResult(errorResult);
      return errorResult;
    } finally {
      setIsLoading(false);
    }
  };

  return { result, isLoading, detect };
}
