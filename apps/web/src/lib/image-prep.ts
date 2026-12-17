import { VISION_IMAGE_MAX_BYTES, visionImageMimeTypes } from "@gatherly/shared";

export type VisionMime = (typeof visionImageMimeTypes)[number];
export type PreparedImage = {
  blob: Blob;
  mimeType: VisionMime;
  fileName: string;
  width: number | null;
  height: number | null;
  previewUrl: string;
};

/** Files larger than this are rejected before any processing. */
export const MAX_INPUT_BYTES = 25 * 1024 * 1024;
const MAX_EDGE = 2048;

export class ImagePrepError extends Error {
  constructor(public readonly reason: "type" | "size" | "decode") {
    super(reason);
  }
}

function isVisionMime(type: string): type is VisionMime {
  return (visionImageMimeTypes as readonly string[]).includes(type);
}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Fall through to <img> decoding (older Safari).
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new ImagePrepError("decode");
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Validates and shrinks a photo in the browser: max 2048px on the long edge, re-encoded as
 * WebP/JPEG. GIFs stay untouched so animations survive. Phone photos (HEIC) are not
 * decodable everywhere, so only web formats are accepted.
 */
export async function prepareImage(file: File): Promise<PreparedImage> {
  if (!isVisionMime(file.type)) throw new ImagePrepError("type");
  if (file.size > MAX_INPUT_BYTES) throw new ImagePrepError("size");
  const baseName = file.name.replace(/\.[^.]+$/, "") || "photo";

  if (file.type === "image/gif") {
    if (file.size > VISION_IMAGE_MAX_BYTES) throw new ImagePrepError("size");
    const decoded = await decode(file).catch(() => null);
    decoded?.close();
    return { blob: file, mimeType: "image/gif", fileName: file.name, width: decoded?.width ?? null, height: decoded?.height ?? null, previewUrl: URL.createObjectURL(file) };
  }

  const decoded = await decode(file);
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(decoded.width, decoded.height));
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    const smallEnough = scale === 1 && file.size <= 1.5 * 1024 * 1024;
    if (smallEnough) {
      return { blob: file, mimeType: file.type as VisionMime, fileName: file.name, width, height, previewUrl: URL.createObjectURL(file) };
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new ImagePrepError("decode");
    context.imageSmoothingQuality = "high";
    context.drawImage(decoded.source, 0, 0, width, height);

    const keepAlpha = file.type === "image/png" || file.type === "image/webp";
    let blob = await toBlob(canvas, "image/webp", 0.86);
    let mimeType: VisionMime = "image/webp";
    if (!blob || blob.type !== "image/webp") {
      blob = await toBlob(canvas, keepAlpha ? "image/png" : "image/jpeg", 0.86);
      mimeType = keepAlpha ? "image/png" : "image/jpeg";
    }
    if (!blob) throw new ImagePrepError("decode");
    if (blob.size > VISION_IMAGE_MAX_BYTES) {
      blob = await toBlob(canvas, "image/jpeg", 0.72);
      mimeType = "image/jpeg";
      if (!blob || blob.size > VISION_IMAGE_MAX_BYTES) throw new ImagePrepError("size");
    }
    const extension = mimeType.split("/")[1] === "jpeg" ? "jpg" : mimeType.split("/")[1];
    return { blob, mimeType, fileName: `${baseName}.${extension}`, width, height, previewUrl: URL.createObjectURL(blob) };
  } finally {
    decoded.close();
  }
}
