# Dental AI Image Assistant (Before/After)

A Next.js app that lets users upload a smile photo, validate it contains a face with visible teeth, then generate a “treatment result” image and compare **before/after** with an overlay slider.

## Features

- 🖼️ Image upload with drag-and-drop support
- ✅ Client-side face validation (runs in the browser)
- ✨ Prompt generation / analysis with Google Gemini
- 🧪 Image-to-image generation with Replicate (best for adding braces / dental edits)
- 🪄 Dental treatment presets (braces, whitening, close gaps, align teeth, perfect smile)
- 📊 Real-time progress tracking
- 💾 Download processed images
- 🎨 Modern UI with Tailwind CSS and Shadcn UI
- 🧷 Before/After overlay slider

## Getting Started

### Prerequisites

- Node.js 18+ 
- npm or yarn
- Google Gemini API key (get one at [Google AI Studio](https://makersuite.google.com/app/apikey))
- Replicate API token (get one at `https://replicate.com/account/api-tokens`)

### Installation

1. Install dependencies:
```bash
npm install
```

2. Create a `.env.local` file in the root directory:

```
GEMINI_API_KEY=your_gemini_api_key_here
REPLICATE_API_TOKEN=your_replicate_api_token_here
```

### Development

Run the development server:
```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Build

Build for production:
```bash
npm run build
npm start
```

## Usage

1. Upload an image by dragging and dropping or clicking to select
2. Click "Process with Diffusion" to start processing
3. Wait for the AI to process your image
4. Download the result when processing is complete

## Tech Stack

- **Next.js 14** - React framework with App Router
- **TypeScript** - Type safety
- **Tailwind CSS** - Styling
- **Shadcn UI** - UI components
- **Google Gemini API** - analysis + prompt generation
- **Replicate** - image-to-image generation
- **Radix UI** - Accessible component primitives

## API Configuration

The application uses:

- **Gemini** for analysis and generating a strong dental-edit prompt
- **Replicate** for image-to-image generation (modifies the uploaded photo)

```
GEMINI_API_KEY=your_api_key_here
REPLICATE_API_TOKEN=your_replicate_token_here
```

### Notes

- The server API route will return an error if `REPLICATE_API_TOKEN` is not set (so you don’t silently get the original image back).

## License

MIT
