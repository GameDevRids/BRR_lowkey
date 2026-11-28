import "server-only";
import sharp, { type Metadata } from "sharp";

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_EDGE = 1440;
const MIN_EDGE = 320;
const MAX_INPUT_PIXELS = 40_000_000;
const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp", "avif", "heif"]);

export class PhotoError extends Error {
  constructor(public code: "too_big" | "not_image" | "too_small") {
    super(code);
  }
}

export type ProcessedPhoto = { data: Buffer; width: number; height: number };

/**
 * Re-encodes an uploaded photo to WebP. Decoding and re-encoding from pixels
 * drops every piece of metadata: EXIF (including GPS location, camera serial
 * and time), XMP, IPTC and ICC. Orientation is applied to the pixels first so
 * the photo still faces the right way. The type is decided from the file's
 * content, never from its name or the browser's claimed MIME type.
 */
export async function processPhoto(input: Buffer): Promise<ProcessedPhoto> {
  if (input.byteLength === 0 || input.byteLength > MAX_UPLOAD_BYTES) throw new PhotoError("too_big");

  let meta: Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  } catch {
    throw new PhotoError("not_image");
  }
  if (!meta.format || !ALLOWED_FORMATS.has(meta.format)) throw new PhotoError("not_image");

  try {
    const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, pages: 1 })
      .rotate() // apply EXIF orientation, then forget it
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
      .toColourspace("srgb")
      .webp({ quality: 82, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    if (Math.min(info.width, info.height) < MIN_EDGE) throw new PhotoError("too_small");
    return { data, width: info.width, height: info.height };
  } catch (e) {
    if (e instanceof PhotoError) throw e;
    throw new PhotoError("not_image");
  }
}
