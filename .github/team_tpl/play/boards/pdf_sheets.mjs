// The board as a PDF with real words, lines and links (spec BD-03 §22): what the browser gives to shared/pdf_vector.mjs, which writes the
// file: how wide the words are, pictures as points, signs our font does not have.
import { centerOf, boundsOf, touches, turnedBounds } from "./shared/geometry.mjs";
import { isInDeck } from "./shared/deck_slides.mjs";
import { settingsOf } from "./shared/board_settings.mjs";
import { fillColor, FRAME_TITLE_SIZE, THEMES } from "./shared/draw.mjs";
import { stackOf } from "./shared/fonts.mjs";
import { buildVectorPdf } from "./shared/pdf_vector.mjs";
import { wrapClamped } from "./shared/text.mjs";
import { readPicture } from "./api.mjs";

const FONT = "fonts/LiberationSans.ttf";
const LARGEST_PICTURE = 2400;
const SIGN_SHARP = 4;

let font = null;

async function readFontFile() {
  if (!font) {
    const answer = await fetch(new URL(FONT, import.meta.url));
    if (!answer.ok) {
      throw new Error("шрифт для PDF не загрузился, проверьте интернет");
    }
    font = new Uint8Array(await answer.arrayBuffer());
  }
  return font;
}

const fontOf = ({ size, bold, italic, font: name }) => `${italic ? "italic " : ""}${bold ? "600 " : ""}${size}px ${stackOf(name)}`;

function sheetOf(across, down) {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width: Math.max(1, Math.ceil(across)), height: Math.max(1, Math.ceil(down)) });
  return { canvas, context: canvas.getContext("2d") };
}

// Colours and how solid a point is go apart: that is how a PDF keeps a picture with holes.
function pointsOf({ canvas, context }) {
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const [colors, alpha] = [new Uint8Array(data.length / 4 * 3), new Uint8Array(data.length / 4)];
  let isSolid = true;
  for (let i = 0; i < alpha.length; i++) {
    colors.set(data.subarray(i * 4, i * 4 + 3), i * 3);
    alpha[i] = data[i * 4 + 3];
    isSolid &&= alpha[i] === 255;
  }
  return { across: canvas.width, down: canvas.height, colors, alpha, isSolid };
}

const jpegOf = canvas => new Promise(resolve => canvas.toBlob(async blob => resolve(new Uint8Array(await blob.arrayBuffer())),
  "image/jpeg", 0.92));

async function readImage(file, lost) {
  try {
    const picture = await createImageBitmap(await readPicture(file));
    const share = Math.min(1, LARGEST_PICTURE / Math.max(picture.width, picture.height));
    const sheet = sheetOf(picture.width * share, picture.height * share);
    sheet.context.drawImage(picture, 0, 0, sheet.canvas.width, sheet.canvas.height);
    picture.close();
    const { isSolid, ...points } = pointsOf(sheet);
    return isSolid ? { across: points.across, down: points.down, jpeg: await jpegOf(sheet.canvas) } : points;
  } catch (error) {
    lost.add(file);
    return null;
  }
}

function drawSign(text, part, measure) {
  const { size } = part;
  const sheet = sheetOf(measure(text, part) * SIGN_SHARP, size * 1.3 * SIGN_SHARP);
  sheet.context.scale(SIGN_SHARP, SIGN_SHARP);
  sheet.context.font = fontOf(part);
  sheet.context.fillStyle = part.color;
  sheet.context.fillText(text, 0, size);
  return pointsOf(sheet);
}

const frameTitle = (object, theme) => ({ size: FRAME_TITLE_SIZE, bold: true, color: theme.muted, anchor: "start",
  lines: [{ text: wrapClamped(object.text || "", object.width, FRAME_TITLE_SIZE, 1, true)[0], x: object.x + 2, y: object.y - 10 }] });

// areas: one sheet each. -> { bytes, lost: how many pictures did not load }
export async function vectorPdf(screen, areas, { title, say }) {
  const { view, store } = screen;
  const theme = THEMES.light;
  const { color } = settingsOf(store.objects);
  const { context } = sheetOf(1, 1);
  const measure = (text, part) => {
    context.font = fontOf(part);
    return context.measureText(text).width;
  };
  const left = screen.leavingNow;
  const objects = view.layers().filter(object => object.type !== "comment" && left.has(object.id));
  const sheets = areas.map(area => {
    const seen = objects.filter(object => touches(view.drawingOf(object).bounds || { x: 1e9, y: 1e9, width: 0, height: 0 }, area));
    return { area, ground: color ? fillColor(color) : "#ffffff", things: seen.map(object => ({ opacity: object.opacity ?? 1,
      turn: object.angle ? [object.angle, ...centerOf(boundsOf(object))] : null,
      parts: [...(object.type === "frame" && !isInDeck(object, store.objects) ? [frameTitle(object, theme)] : []),
        ...view.partsFor(object, theme)] })),
    links: seen.filter(object => object.href || object.url).map(object => ({ ...turnedBounds(object), url: object.href || object.url })) };
  });
  const lost = new Set();
  const bytes = await buildVectorPdf(sheets, { title, font: await readFontFile(), say, measure, picture: file => readImage(file, lost),
    letters: (text, part) => drawSign(text, part, measure) });
  return { bytes, lost: lost.size };
}
