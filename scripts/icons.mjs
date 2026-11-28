// Writes the logo and app icons from src/lib/logo.ts. Run: node scripts/icons.mjs
// (Node strips the TypeScript types itself.)
import { writeFileSync } from "node:fs";
import sharp from "sharp";
import * as L from "../src/lib/logo.ts";

const grad = `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="4" y1="20" x2="96" y2="80">${L.GRAD.map(
  ([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`,
).join("")}</linearGradient>`;
const strokes = (w) => `fill="none" stroke="url(#g)" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
const full = `<g ${strokes(L.LOGO_STROKE)}><path d="${L.LOGO_LOOP}" fill="url(#g)" fill-opacity=".16"/><path d="${L.LOGO_TAIL}"/></g>`;
const small = `<g ${strokes(L.LOGO_SMALL_STROKE)}><path d="${L.LOGO_SMALL_OUTLINE}" fill="url(#g)" fill-opacity=".16"/><path d="${L.LOGO_SMALL_CLEFT}"/><path d="${L.LOGO_SMALL_TAIL}"/></g>`;
const svg = (body, defs = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs>${grad}${defs}</defs>${body}</svg>`;

// Transparent marks: full detail, and the thick version browsers use as the tab favicon.
writeFileSync("public/logo.svg", svg(full));
writeFileSync("public/icon.svg", svg(small));

// App icons: the mark on our dark background with the button glow. `scale` keeps
// it inside the maskable safe zone (the middle 80%) when needed.
const glow = `<filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="2" stdDeviation="3.5" flood-color="#b66cff" flood-opacity=".45"/></filter>`;
const tile = (scale, rounded) =>
  svg(
    `<rect width="100" height="100" ${rounded ? 'rx="22"' : ""} fill="${L.BG}"/><g filter="url(#glow)" transform="translate(50 50) scale(${scale}) translate(-50 -50)">${full}</g>`,
    glow,
  );
const png = (src, size, file) => sharp(Buffer.from(src), { density: 600 }).resize(size, size).png({ compressionLevel: 9 }).toFile(`public/${file}`);

await png(tile(0.78, false), 180, "apple-touch-icon.png"); // iOS rounds the corners itself
await png(tile(0.78, true), 192, "icon-192.png");
await png(tile(0.78, true), 512, "icon-512.png");
await png(tile(0.62, false), 512, "icon-maskable-512.png");
await png(svg(small), 32, "favicon-32.png"); // for browsers without SVG favicons
console.log("logo and icons written");
