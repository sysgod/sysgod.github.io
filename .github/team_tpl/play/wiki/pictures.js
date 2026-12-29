// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// What a picture is, by its own bytes: for Word and PDF (spec WK-07). Shared with the page.
import { inflate } from "./unpack.js";

const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const MOST_DOTS = 40_000_000;

// { type: "png" | "jpeg", width, height, colours } or null for everything else: the browser turns those into one of the two.
export function pictureOf(bytes) {
  if (bytes.length > 33 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    const data = view(bytes);
    return { type: "png", width: data.getUint32(16), height: data.getUint32(20), depth: bytes[24], colours: bytes[25],
      isWoven: bytes[28] === 1 };
  }
  if (bytes[0] === 0xFF && bytes[1] === 0xD8) {
    for (let at = 2; at + 9 < bytes.length;) {
      if (bytes[at] !== 0xFF) {
        at++;
        continue;
      }
      const mark = bytes[at + 1];
      if (mark >= 0xC0 && mark <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(mark)) {
        return { type: "jpeg", height: (bytes[at + 5] << 8) | bytes[at + 6], width: (bytes[at + 7] << 8) | bytes[at + 8],
          colours: bytes[at + 9] };
      }
      at += mark === 0xFF ? 1 : mark >= 0xD0 && mark <= 0xD9 ? 2 : 2 + ((bytes[at + 2] << 8) | bytes[at + 3]);
    }
  }
  return null;
}

// A PNG of 8 bits -> { rgb, alpha } without its filters. null: a rare kind (16 bits, woven), the caller leaves it out.
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
export async function pngDots(bytes, picture, guard) {
  const { width, height, depth, colours, isWoven } = picture;
  if (depth !== 8 || isWoven || width * height > MOST_DOTS || !CHANNELS[colours]) {
    return null;
  }
  const data = view(bytes);
  const packed = [];
  let [palette, clear] = [null, null];
  for (let at = 8; at + 8 <= bytes.length;) {
    const size = data.getUint32(at);
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + size);
    if (name === "IDAT") {
      packed.push(body);
    } else if (name === "PLTE") {
      palette = body;
    } else if (name === "tRNS") {
      clear = body;
    }
    at += size + 12;
  }
  const whole = new Uint8Array(await new Blob(packed).arrayBuffer());
  const raw = await inflate(whole, guard, { kind: "deflate", name: "картинка", isLoose: true });
  const count = CHANNELS[colours];
  const line = width * count;
  if (raw.length < (line + 1) * height) {
    return null;
  }
  const dots = new Uint8Array(line * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (line + 1)];
    for (let x = 0; x < line; x++) {
      const left = x >= count ? dots[y * line + x - count] : 0;
      const up = y ? dots[(y - 1) * line + x] : 0;
      const corner = y && x >= count ? dots[(y - 1) * line + x - count] : 0;
      const value = raw[y * (line + 1) + 1 + x];
      dots[y * line + x] = value + (filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : filter === 4
        ? nearest(left, up, corner) : 0);
    }
  }
  const rgb = new Uint8Array(width * height * 3);
  const alpha = colours >= 4 || clear ? new Uint8Array(width * height).fill(255) : null;
  for (let i = 0; i < width * height; i++) {
    const at = i * count;
    const place = colours === 3 ? dots[at] * 3 : at;
    const from = colours === 3 ? palette || dots : dots;
    const isGray = colours === 0 || colours === 4;
    rgb[i * 3] = from[place];
    rgb[i * 3 + 1] = from[place + (isGray ? 0 : 1)];
    rgb[i * 3 + 2] = from[place + (isGray ? 0 : 2)];
    if (alpha) {
      alpha[i] = colours === 4 ? dots[at + 1] : colours === 6 ? dots[at + 3] : colours === 3 && dots[at] < clear.length ? clear[dots[at]]
        : 255;
    }
  }
  return { rgb, alpha };
}

function nearest(left, up, corner) {
  const guess = left + up - corner;
  const [toLeft, toUp, toCorner] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
  return toLeft <= toUp && toLeft <= toCorner ? left : toUp <= toCorner ? up : corner;
}
