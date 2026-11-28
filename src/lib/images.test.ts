import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { PhotoError, processPhoto } = await import("./images");

async function photoWithGps(width = 2000, height = 1500) {
  const img = sharp({ create: { width, height, channels: 3, background: { r: 255, g: 107, b: 139 } } })
    .jpeg()
    .withExif({
      IFD0: { Make: "TestCam", Model: "Secret Serial 123" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "19/1 4/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "72/1 52/1 0/1" },
    });
  return img.toBuffer();
}

describe("processPhoto", () => {
  it("the test fixture really does carry GPS EXIF", async () => {
    const input = await photoWithGps();
    const meta = await sharp(input).metadata();
    expect(meta.exif?.byteLength).toBeGreaterThan(0);
    expect(input.includes(Buffer.from("Secret Serial 123"))).toBe(true);
  });

  it("strips every bit of metadata and outputs WebP within 1440px", async () => {
    const out = await processPhoto(await photoWithGps());
    const meta = await sharp(out.data).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.iptc).toBeUndefined();
    expect(meta.icc).toBeUndefined();
    expect(out.data.includes(Buffer.from("Secret Serial 123"))).toBe(false);
    expect(out.data.includes(Buffer.from("TestCam"))).toBe(false);
    expect([out.width, out.height]).toEqual([1440, 1080]);
  });

  it("applies the EXIF rotation to the pixels before dropping it", async () => {
    // A landscape JPEG tagged with EXIF orientation 6 (rotate 90°), like phone cameras write.
    const input = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#8b6cff" } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    expect((await sharp(input).metadata()).orientation).toBe(6);
    const out = await processPhoto(input);
    expect([out.width, out.height]).toEqual([800, 1200]);
    expect((await sharp(out.data).metadata()).orientation).toBeUndefined();
  });

  it("rejects non-images, renamed files, tiny images and huge uploads", async () => {
    const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof PhotoError ? e.code : "other"));
    expect(await code(processPhoto(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")))).toBe("not_image");
    expect(await code(processPhoto(Buffer.from("GIF89a not really")))).toBe("not_image");
    expect(await code(processPhoto(Buffer.alloc(0)))).toBe("too_big");
    expect(await code(processPhoto(Buffer.alloc(8 * 1024 * 1024 + 1)))).toBe("too_big");
    const tiny = await sharp({ create: { width: 100, height: 100, channels: 3, background: "#000" } }).png().toBuffer();
    expect(await code(processPhoto(tiny))).toBe("too_small");
  });
});
