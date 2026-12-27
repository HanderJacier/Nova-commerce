"use client";

import { useState } from "react";
import Image, { type ImageProps } from "next/image";

type ProductImageProps = Omit<ImageProps, "src"> & { src: string | null };

export default function ProductImage({ src, alt, ...props }: ProductImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  let source = "/file.svg";
  let external = false;
  if (src && src !== failedSrc) {
    try {
      const url = new URL(src);
      if (url.protocol === "https:" || url.protocol === "http:") {
        source = url.href;
        external = url.protocol !== "https:" || url.host !== "images.unsplash.com";
      }
    } catch {
      // Invalid legacy URLs use the same placeholder as missing images.
    }
  }
  return <Image {...props} src={source} alt={alt} unoptimized={external} referrerPolicy="no-referrer" onError={() => setFailedSrc(src)} />;
}
