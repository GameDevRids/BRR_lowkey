// Decides a voice note's type from its first bytes, never from the browser's
// claimed MIME type or a file name. Only the formats browsers record are allowed.

export const MAX_VOICE_BYTES = 1_500_000; // ~60 s of Opus/AAC at recording bitrates
export const MAX_VOICE_MS = 60_000;

export type AudioKind = { ext: "webm" | "ogg" | "m4a"; contentType: "audio/webm" | "audio/ogg" | "audio/mp4" };

export function sniffAudio(buf: Uint8Array): AudioKind | null {
  if (buf.length < 12) return null;
  // WebM / Matroska: EBML header 1A 45 DF A3 (Chrome, Firefox, Edge)
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { ext: "webm", contentType: "audio/webm" };
  }
  // Ogg: "OggS"
  if (buf[0] === 0x4f && buf[1] === 0x67 && buf[2] === 0x67 && buf[3] === 0x53) {
    return { ext: "ogg", contentType: "audio/ogg" };
  }
  // MP4 / M4A: "ftyp" at offset 4 (Safari)
  if (buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) {
    return { ext: "m4a", contentType: "audio/mp4" };
  }
  return null;
}
