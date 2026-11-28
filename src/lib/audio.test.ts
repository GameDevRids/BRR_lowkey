import { describe, expect, it } from "vitest";
import { sniffAudio } from "./audio";

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);

describe("sniffAudio", () => {
  it("recognises what browsers record", () => {
    expect(sniffAudio(bytes(0x1a, 0x45, 0xdf, 0xa3))?.contentType).toBe("audio/webm");
    expect(sniffAudio(bytes(0x4f, 0x67, 0x67, 0x53))?.contentType).toBe("audio/ogg");
    expect(sniffAudio(bytes(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70))?.ext).toBe("m4a");
  });
  it("rejects anything else, whatever it claims to be", () => {
    expect(sniffAudio(new TextEncoder().encode("<script>alert(1)</script>"))).toBeNull();
    expect(sniffAudio(bytes(0x89, 0x50, 0x4e, 0x47))).toBeNull(); // PNG
    expect(sniffAudio(bytes(0x49, 0x44, 0x33))).toBeNull(); // MP3 is not something browsers record
    expect(sniffAudio(new Uint8Array(4))).toBeNull();
  });
});
