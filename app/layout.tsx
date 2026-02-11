import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Dental AI – See Your New Smile",
  description:
    "Upload a selfie and instantly preview dental treatments like braces, whitening, and more — powered by AI image diffusion.",
  metadataBase: new URL("https://dental-photo-ai.vercel.app"),
  openGraph: {
    title: "Dental AI – See Your New Smile",
    description:
      "Upload a selfie and instantly preview dental treatments like braces, whitening, and more.",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Before and after dental AI preview",
      },
    ],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Dental AI – See Your New Smile",
    description:
      "Upload a selfie and instantly preview dental treatments like braces, whitening, and more.",
    images: ["/og-image.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={inter.className}>{children}</body>
    </html>
  );
}
