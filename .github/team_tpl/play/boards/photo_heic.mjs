// A HEIC photo becomes a usual picture. Safari reads such a file itself; elsewhere its frames go through the video decoder of the browser,
// and where that knows no H.265, the small picture inside of the file is taken. -> { canvas, isSmall }
import { readHeif } from "./shared/heif_box.mjs";

const LARGEST = 4096;
const WAIT_MS = 20000;
export const isHeic = file => /\.(heic|heif)$/i.test(file.name) || /^image\/hei[cf]/.test(file.type);

const canvasOf = (width, height) => Object.assign(document.createElement("canvas"),
  { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) });

function fromImage(image) {
  const share = Math.min(1, LARGEST / Math.max(image.width, image.height));
  const canvas = canvasOf(image.width * share, image.height * share);
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function decode({ codec, description, tiles, columns, tileWidth, tileHeight, width, height }) {
  const { VideoDecoder, EncodedVideoChunk } = globalThis;
  const config = { codec, description, codedWidth: tileWidth, codedHeight: tileHeight };
  if (!tiles.length || !VideoDecoder || !(await VideoDecoder.isConfigSupported(config)).supported) {
    return null;
  }
  const share = Math.min(1, LARGEST / Math.max(width, height));
  const canvas = canvasOf(width * share, height * share);
  const context = canvas.getContext("2d");
  let count = 0;
  await new Promise((resolve, reject) => {
    const decoder = new VideoDecoder({ error: reject, output: frame => {
      const index = Math.round(frame.timestamp / 1000);
      const [column, row] = [index % columns, Math.floor(index / columns)];
      context.drawImage(frame, column * tileWidth * share, row * tileHeight * share, tileWidth * share + 0.5, tileHeight * share + 0.5);
      frame.close();
      count += 1;
    } });
    decoder.configure(config);
    tiles.forEach((data, index) => decoder.decode(new EncodedVideoChunk({ type: "key", timestamp: index * 1000, data })));
    decoder.flush().then(resolve, reject);
    setTimeout(() => reject(new Error("снимок не распаковался")), WAIT_MS);
  });
  return count === tiles.length ? canvas : null;
}

// The camera writes the picture as it was held and says how to turn it: a number of quarter turns to the left, then a mirror.
function straightened(canvas, turns, mirror) {
  if (!turns && mirror < 0) {
    return canvas;
  }
  const isSide = turns % 2 === 1;
  const made = canvasOf(isSide ? canvas.height : canvas.width, isSide ? canvas.width : canvas.height);
  const context = made.getContext("2d");
  context.translate(made.width / 2, made.height / 2);
  mirror >= 0 && context.scale(mirror ? -1 : 1, mirror ? 1 : -1);
  context.rotate(-turns * Math.PI / 2);
  context.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return made;
}

export async function readPhoto(file) {
  const own = await createImageBitmap(file).catch(() => null);
  if (own) {
    return { canvas: fromImage(own), isSmall: false };
  }
  const read = readHeif(new Uint8Array(await file.arrayBuffer()));
  const canvas = await decode(read).catch(error => {
    console.info("heic", error.message);
    return null;
  });
  if (canvas) {
    return { canvas: straightened(canvas, read.turns, read.mirror), isSmall: false };
  }
  const small = read.small && await createImageBitmap(new Blob([read.small], { type: "image/jpeg" })).catch(() => null);
  if (!small) {
    throw new Error("этот браузер не умеет читать HEIC. Откройте доску в Safari или сохраните фото как JPEG");
  }
  return { canvas: fromImage(small), isSmall: true };
}
