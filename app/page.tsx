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
  const [imageUrlInput, setImageUrlInput] = useState("");
  const [imageSource, setImageSource] = useState<"file" | "url" | null>(null);
  const [isCheckingImageUrl, setIsCheckingImageUrl] = useState(false);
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
    "Add braces to the teeth",
    "Whiten teeth to a natural bright white, change nothing else",
    "Close the gaps between teeth, keep everything else identical",
    "Straighten and align the teeth only",
    "Show perfectly aligned teeth after orthodontic treatment",
    "Fix chipped or uneven teeth edges",
  ];

  const fileToDataUrl = useCallback((file: File) => {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error("Failed to read image file"));
      reader.readAsDataURL(file);
    });
  }, []);

  const handleImageSelect = useCallback((file: File | null) => {
    setSelectedImage(file);
    setResultImage(null);
    setError(null);
    setFaceValidationError(null);
    if (file) {
      if (originalImageUrl?.startsWith("blob:")) URL.revokeObjectURL(originalImageUrl);
      const url = URL.createObjectURL(file);
      setOriginalImageUrl(url);
      setImageSource("file");
      setHasStartedProcessing(false);
      setIsProcessing(false);
      // Auto-detect face after a short delay to let image load
      setTimeout(() => {
        detectFace().catch(console.error);
      }, 500);
    } else {
      if (originalImageUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(originalImageUrl);
      }
      setOriginalImageUrl(null);
      setImageSource(null);
      setHasStartedProcessing(false);
      setIsProcessing(false);
    }
  }, [originalImageUrl, detectFace]);

  const handleDiffuse = useCallback(async () => {
    if (!originalImageUrl) return;
    if (imageSource === "file" && !selectedImage) return;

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
      setProgress(10);
      setLoadingMessage("Analyzing image with AI...");

      let progressInterval: number | null = null;
      try {
        progressInterval = window.setInterval(() => {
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
              return 95;
            }
          });
        }, 800);

        const payload: any = {
          prompt: treatmentPrompt || "Whiten and straighten the teeth slightly for a natural healthy smile, change absolutely nothing else in the photo",
          // Lower strength keeps the edit closer to the original image
          strength: 0.4,
        };

        if (imageSource === "url") {
          payload.imageUrl = originalImageUrl;
        } else {
          const base64Image = await fileToDataUrl(selectedImage as File);
          payload.image = base64Image;
        }

        setLoadingMessage("Connecting to AI service...");
        const response = await fetch("/api/diffuse", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });

        setProgress(98);
        setLoadingMessage("Processing response...");

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Failed to process image");
        }

        if (data.output && data.output.length > 0) {
          const imageUrl = data.output[0];
          setProgress(100);
          setLoadingMessage("Complete!");
          setResultImage(imageUrl);
        } else {
          throw new Error("No output received from diffusion model");
        }
      } finally {
        if (progressInterval) window.clearInterval(progressInterval);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
      setProgress(0);
    } finally {
      setIsProcessing(false);
      setHasStartedProcessing(false);
    }
  }, [originalImageUrl, imageSource, selectedImage, faceResult, detectFace, fileToDataUrl, treatmentPrompt]);

  const handleUseImageUrl = useCallback(async () => {
    const url = imageUrlInput.trim();
    if (!url) return;

    // Only "load" the URL if it actually resolves to an image in the browser.
    setIsCheckingImageUrl(true);
    setError(null);
    setFaceValidationError(null);
    setResultImage(null);

    try {
      // Basic URL sanity checks
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        throw new Error("Invalid URL");
      }
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        throw new Error("URL must start with http:// or https://");
      }

      // Attempt to load the image (does not require CORS)
      await new Promise<void>((resolve, reject) => {
        const img = new window.Image();
        const timeout = window.setTimeout(() => {
          reject(new Error("Timed out loading image URL"));
        }, 8000);

        img.onload = () => {
          window.clearTimeout(timeout);
          resolve();
        };
        img.onerror = () => {
          window.clearTimeout(timeout);
          reject(new Error("Could not load image from URL"));
        };
        img.src = url;
      });

      // URL is good — now we commit it as the selected image source
      setSelectedImage(null);
      if (originalImageUrl?.startsWith("blob:")) URL.revokeObjectURL(originalImageUrl);
      setOriginalImageUrl(url);
      setImageSource("url");
      setHasStartedProcessing(false);
      setIsProcessing(false);

      setTimeout(() => {
        detectFace().catch(console.error);
      }, 500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid image URL");
    } finally {
      setIsCheckingImageUrl(false);
    }
  }, [imageUrlInput, originalImageUrl, detectFace]);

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
          <h1 className="text-4xl font-bold tracking-tight">Dental Smile Assistant</h1>
          <p className="text-muted-foreground">
            Upload a smile photo and see your result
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

              <div className="space-y-2">
                <label className="text-sm font-medium">Or use an image URL</label>
                <div className="flex gap-2">
                  <input
                    value={imageUrlInput}
                    onChange={(e) => setImageUrlInput(e.target.value)}
                    placeholder="https://example.com/image.jpg"
                    disabled={isProcessing || isCheckingImageUrl}
                    className="flex-1 h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleUseImageUrl}
                    disabled={!imageUrlInput.trim() || isProcessing || isCheckingImageUrl}
                  >
                    {isCheckingImageUrl ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Checking...
                      </>
                    ) : (
                      "Load URL"
                    )}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Some hosts block browser access (CORS), which can break face validation. If that happens, download the image and upload it instead.
                </p>
              </div>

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
                disabled={
                  isProcessing ||
                  isCheckingImageUrl ||
                  isDetectingFace ||
                  !originalImageUrl ||
                  (imageSource === "file" && !selectedImage) ||
                  !faceResult?.isValid
                }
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
                    Show me my smile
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
                    <div className="absolute top-2 left-2 bg-black/50 text-white px-2 py-1 rounded text-sm font-medium">
                      Before
                    </div>
                    <div className="absolute top-2 right-2 bg-black/50 text-white px-2 py-1 rounded text-sm font-medium flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-white" />
                      After (generating)
                    </div>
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
                        This may take 30-60 seconds. Please don&apos;t close this page.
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
                  <div className="relative w-full border rounded-lg overflow-hidden bg-muted/50 select-none">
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
                        e.preventDefault();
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
                          draggable={false}
                        />
                        <div className="absolute top-2 left-2 bg-black/50 text-white px-2 py-1 rounded text-sm font-medium">
                          Before
                        </div>
                      </div>

                      {/* After image (overlay, clipped to show on the RIGHT side of the slider) */}
                      <div
                        className="absolute inset-0"
                        style={{
                          clipPath: `inset(0 0 0 ${sliderPosition}%)`,
                        }}
                      >
                        <img
                          src={resultImage}
                          alt="Processed result"
                          className="w-full h-full object-contain"
                          draggable={false}
                        />
                        <div className="absolute top-2 right-2 bg-black/50 text-white px-2 py-1 rounded text-sm font-medium">
                          After
                        </div>
                      </div>

                      {/* Slider handle */}
                      <div
                        className="absolute top-0 bottom-0 w-1 bg-white cursor-ew-resize z-10 shadow-lg touch-none"
                        style={{ left: `${sliderPosition}%`, transform: "translateX(-50%)" }}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleMouseDown();
                        }}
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
