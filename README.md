# Image Assistant - AI Image Diffusion

A Next.js application that allows users to upload images and process them through AI diffusion models using Google's Gemini API.

## Features

- 🖼️ Image upload with drag-and-drop support
- ✨ AI-powered image analysis and enhancement using Gemini
- 📊 Real-time progress tracking
- 💾 Download processed images
- 🎨 Modern UI with Tailwind CSS and Shadcn UI

## Getting Started

### Prerequisites

- Node.js 18+ 
- npm or yarn
- Google Gemini API key (get one at [Google AI Studio](https://makersuite.google.com/app/apikey))

### Installation

1. Install dependencies:
```bash
npm install
```

2. Create a `.env.local` file in the root directory and add your Gemini API key:
```
GEMINI_API_KEY=your_gemini_api_key_here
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
- **Google Gemini API** - AI image analysis and enhancement
- **Radix UI** - Accessible component primitives

## API Configuration

The application uses Google's Gemini API for image analysis and enhancement. The API key should be set in your `.env.local` file:

```
GEMINI_API_KEY=your_api_key_here
```

### Cost Optimization

The app is optimized for cost by:
- **Using Imagen 2 first** (cheaper option) before trying Imagen 3
- **Generating only 1 image** per request to minimize costs
- **Limiting prompt length** to reduce API costs
- **Using Gemini for analysis** (often free tier available)

### Pricing Notes

- **Gemini API**: Often has a generous free tier for analysis
- **Imagen 2**: Typically cheaper than Imagen 3 (~$0.01-0.02 per image)
- **Imagen 3**: Higher quality but more expensive (~$0.02-0.05 per image)

The app automatically tries Imagen 2 first (cheapest) and falls back to Imagen 3 if needed.

## License

MIT
