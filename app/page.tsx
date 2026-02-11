"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import { Wand2, Loader2, GripVertical, Sparkles, AlertCircle } from "lucide-react";
import { ImageUpload } from "@/components/image-upload";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { useFaceDetection } from "@/components/face-detection";

export default function Home() {
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [originalImageUrl, setOriginalImageUrl] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [hasStartedProcessing, setHasStartedProcessing] = useState(false);
  const [resultImage, setResultImage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [loadingMessage, setLoadingMessage] = useState("Preparing image...");
  const [sliderPosition, setSliderPosition] = useState(50); // 0-100 percentage
  const [isDragging, setIsDragging] = useState(false);
  const [treatmentPrompt, setTreatmentPrompt] = useState("");
  const [faceValidationError, setFaceValidationError] = useState<string | null>(null);
  const sliderRef = useRef<HTMLDivElement>(null);

  // Client-side face detection (free, runs in browser)
  const { result: faceResult, isLoading: isDetectingFace, detect: detectFace } = useFaceDetection(originalImageUrl);

  const dentalPresets = [
    "Add braces to straighten teeth",
    "Whiten teeth to a natural bright white",
    "Close gaps between teeth",
    "Straighten and align teeth",
    "Show after treatment - perfect smile with no gaps",
    "Beautify smile - straight, white, and aligned teeth",
  ];

  const handleImageSelect = useCallback((file: File | null) => {
    setSelectedImage(file);
    setResultImage(null);
    setError(null);
    setFaceValidationError(null);
    if (file) {
      const url = URL.createObjectURL(file);
      setOriginalImageUrl(url);
      setHasStartedProcessing(false);
      setIsProcessing(false);
      // Auto-detect face after a short delay to let image load
      setTimeout(() => {
        detectFace().catch(console.error);
      }, 500);
    } else {
      if (originalImageUrl) {
        URL.revokeObjectURL(originalImageUrl);
      }
      setOriginalImageUrl(null);
      setHasStartedProcessing(false);
      setIsProcessing(false);
    }
  }, [originalImageUrl, detectFace]);

  const handleDiffuse = useCallback(async () => {
    if (!selectedImage) return;

    // Re-run face detection to ensure we have the latest result
    let currentFaceResult = faceResult;
    if (!currentFaceResult || !currentFaceResult.isValid) {
      // Try to detect again if we don't have a valid result
      try {
        currentFaceResult = await detectFace();
      } catch (error) {
        console.error("Face detection error:", error);
      }
    }

    // Validate face detection before processing
    if (!currentFaceResult || !currentFaceResult.isValid) {
      setFaceValidationError(
        currentFaceResult?.error || "Please ensure the image contains a face with visible teeth. Click 'Validate Image' to check."
      );
      return;
    }

    setIsProcessing(true);
    setHasStartedProcessing(true);
    setError(null);
    setFaceValidationError(null);
    setProgress(0);
    setResultImage(null);
    setLoadingMessage("Preparing image...");

    try {
      // Convert image to base64
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64Image = reader.result as string;
        setProgress(10);
        setLoadingMessage("Analyzing image with AI...");

        // Simulate progress with different stages
        const progressInterval = setInterval(() => {
          setProgress((prev) => {
            if (prev < 20) {
              setLoadingMessage("Analyzing image with AI...");
              return prev + 2;
            } else if (prev < 40) {
              setLoadingMessage("Generating enhancement prompt...");
              return prev + 2;
            } else if (prev < 60) {
              setLoadingMessage("Sending to image generation model...");
              return prev + 2;
            } else if (prev < 85) {
              setLoadingMessage("AI is generating your image...");
              return prev + 2;
            } else if (prev < 95) {
              setLoadingMessage("Finalizing image...");
              return prev + 1;
            } else {
              clearInterval(progressInterval);
              return 95;
            }
          });
        }, 800);

        try {
          setLoadingMessage("Connecting to AI service...");
          const response = await fetch("/api/diffuse", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              image: base64Image,
              prompt: treatmentPrompt || "enhance and beautify the smile with professional dental treatment results",
              strength: 0.75,
            }),
          });

          clearInterval(progressInterval);
          setProgress(98);
          setLoadingMessage("Processing response...");

          const data = await response.json();
          console.log("API Response:", data);

          if (!response.ok) {
            throw new Error(data.error || "Failed to process image");
          }

          if (data.output && data.output.length > 0) {
            const imageUrl = data.output[0];
            console.log("Setting result image URL:", imageUrl);
            setProgress(100);
            setLoadingMessage("Complete!");
            setResultImage(imageUrl);
          } else {
            console.error("No output in response:", data);
            throw new Error("No output received from diffusion model");
          }
        } catch (err) {
          clearInterval(progressInterval);
          throw err;
        }
      };

      reader.onerror = () => {
        throw new Error("Failed to read image file");
      };

      reader.readAsDataURL(selectedImage);
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
      setProgress(0);
    } finally {
      setIsProcessing(false);
      setHasStartedProcessing(false);
    }
  }, [selectedImage, faceResult, detectFace]);

  const handleSliderMove = useCallback((clientX: number) => {
    if (!sliderRef.current) return;
    const rect = sliderRef.current.getBoundingClientRect();
    const x = clientX - rect.left;
    const percentage = Math.max(0, Math.min(100, (x / rect.width) * 100));
    setSliderPosition(percentage);
  }, []);

  const handleMouseDown = useCallback(() => {
    setIsDragging(true);
  }, []);

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (isDragging) {
        handleSliderMove(e.clientX);
      }
    },
    [isDragging, handleSliderMove]
  );

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  const handleTouchMove = useCallback(
    (e: TouchEvent) => {
      if (isDragging && e.touches[0]) {
        handleSliderMove(e.touches[0].clientX);
      }
    },
    [isDragging, handleSliderMove]
  );

  // Add event listeners for mouse and touch drag
  useEffect(() => {
    if (isDragging) {
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
      window.addEventListener("touchmove", handleTouchMove);
      window.addEventListener("touchend", handleMouseUp);
      return () => {
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
        window.removeEventListener("touchmove", handleTouchMove);
        window.removeEventListener("touchend", handleMouseUp);
      };
    }
  }, [isDragging, handleMouseMove, handleMouseUp, handleTouchMove]);

  return (
    <main className="min-h-screen bg-gradient-to-br from-background to-muted/20 p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-8">
        <div className="text-center space-y-2">
          <h1 className="text-4xl font-bold tracking-tight">Image Assistant</h1>
          <p className="text-muted-foreground">
            Upload an image and transform it with AI diffusion models
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Upload Image</CardTitle>
              <CardDescription>
                Select or drag and drop an image to get started
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <ImageUpload
                onImageSelect={handleImageSelect}
                selectedImage={selectedImage}
                disabled={isProcessing}
              />

              {/* Face Detection Status */}
              {originalImageUrl && (
                <div className="space-y-2">
                  {isDetectingFace && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Detecting face and teeth...</span>
                    </div>
                  )}
                  {faceResult && (
                    <div
                      className={`rounded-lg p-3 text-sm ${faceResult.isValid
                        ? "bg-green-50 text-green-800 dark:bg-green-900/20 dark:text-green-400"
                        : "bg-yellow-50 text-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-400"
                        }`}
                    >
                      <div className="flex items-center gap-2">
                        {faceResult.isValid ? (
                          <>
                            <span>✓</span>
                            <span>Face with visible teeth detected</span>
                          </>
                        ) : (
                          <>
                            <AlertCircle className="h-4 w-4" />
                            <span>{faceResult.error || "Face or teeth not detected"}</span>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => detectFace()}
                    disabled={isDetectingFace || !originalImageUrl}
                    className="w-full"
                  >
                    {isDetectingFace ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Validating...
                      </>
                    ) : (
                      "Validate Image"
                    )}
                  </Button>
                </div>
              )}

              {faceValidationError && (
                <div className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                  <p className="font-medium">Validation Required</p>
                  <p>{faceValidationError}</p>
                </div>
              )}

              <div className="space-y-2">
                <label className="text-sm font-medium">Treatment Instructions (Optional)</label>
                <Textarea
                  placeholder="Describe the dental treatment you want to see... (e.g., 'Add braces', 'Whiten teeth', 'Close gaps', 'Show perfect smile after treatment')"
                  value={treatmentPrompt}
                  onChange={(e) => setTreatmentPrompt(e.target.value)}
                  disabled={isProcessing}
                  rows={3}
                />
                <div className="flex flex-wrap gap-2">
                  {dentalPresets.map((preset, index) => (
                    <Button
                      key={index}
                      variant="outline"
                      size="sm"
                      onClick={() => setTreatmentPrompt(preset)}
                      disabled={isProcessing}
                      className="text-xs"
                    >
                      <Sparkles className="h-3 w-3 mr-1" />
                      {preset}
                    </Button>
                  ))}
                </div>
              </div>

              <Button
                onClick={handleDiffuse}
                disabled={!selectedImage || isProcessing}
                className="w-full"
                size="lg"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Processing...
                  </>
                ) : (
                  <>
                    <Wand2 className="mr-2 h-4 w-4" />
                    Process with Diffusion
                  </>
                )}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Before & After</CardTitle>
              <CardDescription>
                Compare the original and processed images
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {isProcessing && hasStartedProcessing && (
                <div className="relative">
                  {originalImageUrl && (
                    <div className="relative w-full border rounded-lg overflow-hidden bg-muted/50 opacity-50">
                      <img
                        src={originalImageUrl}
                        alt="Processing..."
                        className="w-full h-auto object-contain"
                        style={{ aspectRatio: "1 / 1", maxHeight: "600px" }}
                      />
                    </div>
                  )}
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-background/90 backdrop-blur-sm rounded-lg z-10">
                    <Loader2 className="h-16 w-16 animate-spin text-primary mb-6" />
                    <div className="text-center space-y-3">
                      <p className="text-xl font-semibold">{loadingMessage}</p>
                      <Progress value={progress} className="w-full max-w-md mt-4" />
                      <div className="flex items-center justify-center gap-2 mt-2">
                        <p className="text-sm font-medium text-muted-foreground">
                          {progress}% complete
                        </p>
                      </div>
                      <p className="text-xs text-muted-foreground mt-4">
                        This may take 30-60 seconds. Please don't close this page.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {error && (
                <div className="rounded-lg bg-destructive/10 p-4 text-sm text-destructive">
                  <p className="font-medium">Error</p>
                  <p>{error}</p>
                </div>
              )}

              {resultImage && originalImageUrl && !isProcessing && (
                <div className="space-y-4">
                  <div className="relative w-full border rounded-lg overflow-hidden bg-muted/50">
                    <div
                      ref={sliderRef}
                      className="relative w-full cursor-ew-resize"
                      style={{ aspectRatio: "1 / 1", maxHeight: "600px" }}
                      onMouseMove={(e) => {
                        if (isDragging) {
                          handleSliderMove(e.clientX);
                        }
                      }}
                      onMouseDown={(e) => {
                        if (!isDragging) {
                          handleSliderMove(e.clientX);
                          setIsDragging(true);
                        }
                      }}
                      onMouseLeave={() => setIsDragging(false)}
                      onTouchMove={(e) => {
                        if (isDragging && e.touches[0]) {
                          handleSliderMove(e.touches[0].clientX);
                        }
                      }}
                      onTouchStart={(e) => {
                        if (e.touches[0]) {
                          e.preventDefault();
                          handleSliderMove(e.touches[0].clientX);
                          setIsDragging(true);
                        }
                      }}
                    >
                      {/* Before image (background) */}
                      <div className="absolute inset-0">
                        <img
                          src={originalImageUrl}
                          alt="Original"
                          className="w-full h-full object-contain"
                        />
                        <div className="absolute top-2 left-2 bg-black/50 text-white px-2 py-1 rounded text-sm font-medium">
                          Before
                        </div>
                      </div>

                      {/* After image (overlay with clip) */}
                      <div
                        className="absolute inset-0"
                        style={{
                          clipPath: `inset(0 ${100 - sliderPosition}% 0 0)`,
                        }}
                      >
                        <img
                          src={resultImage}
                          alt="Processed result"
                          className="w-full h-full object-contain"
                        />
                        <div className="absolute top-2 right-2 bg-black/50 text-white px-2 py-1 rounded text-sm font-medium">
                          After
                        </div>
                      </div>

                      {/* Slider handle */}
                      <div
                        className="absolute top-0 bottom-0 w-1 bg-white cursor-ew-resize z-10 shadow-lg touch-none"
                        style={{ left: `${sliderPosition}%`, transform: "translateX(-50%)" }}
                        onMouseDown={handleMouseDown}
                        onTouchStart={handleMouseDown}
                      >
                        <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 w-8 h-8 bg-white rounded-full shadow-lg flex items-center justify-center border-2 border-primary">
                          <GripVertical className="h-4 w-4 text-primary" />
                        </div>
                      </div>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => {
                      const link = document.createElement("a");
                      link.href = resultImage;
                      link.download = "diffused-image.png";
                      link.click();
                    }}
                  >
                    Download Result
                  </Button>
                </div>
              )}

              {!resultImage && !isProcessing && !error && (
                <div className="flex items-center justify-center h-64 border-2 border-dashed rounded-lg border-muted-foreground/25">
                  <p className="text-sm text-muted-foreground">
                    Processed image will appear here
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </main>
  );
}
