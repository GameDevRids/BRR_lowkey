// Generates the PNG app icons from public/icon.svg. Run: node scripts/icons.mjs
import sharp from "sharp";

const svg = "public/icon.svg";
for (const [size, name] of [
  [192, "icon-192.png"],
  [512, "icon-512.png"],
  [180, "apple-touch-icon.png"],
]) {
  await sharp(svg, { density: 300 }).resize(size, size).png({ compressionLevel: 9 }).toFile(`public/${name}`);
}
// Maskable: the heart inside the safe zone, on the brand background.
await sharp({ create: { width: 512, height: 512, channels: 4, background: "#140b24" } })
  .composite([{ input: await sharp(svg, { density: 300 }).resize(360, 360).png().toBuffer(), gravity: "centre" }])
  .png({ compressionLevel: 9 })
  .toFile("public/icon-maskable-512.png");
console.log("icons written");
