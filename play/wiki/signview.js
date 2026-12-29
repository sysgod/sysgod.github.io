// Draws the sign of a page wherever it stands: an emoji, a drawn sign in a colour, an emoji of the studio, a picture beside the page
// (signs.js says which is which). A picture that is closed or gone gives its place to the plain sign of a page.
import { call, imageAddress, recall, remember } from "./api.js";
import { icon, make } from "./dom.js";
import { resolveTarget, setOwnEmoji } from "./markdown.js";
import { readSign } from "./signs.js";
import { SIGN_SET } from "./signset.js";

const WAIT_MS = 30;

// ---------------- drawn signs ----------------
export function drawnSign(name, colour = "") {
  const known = Object.hasOwn(SIGN_SET, name);
  let sign;
  try {
    sign = icon(known ? "page" : name);
  } catch {
    sign = icon("page");
  }
  if (known) {
    sign.querySelector("path").setAttribute("d", SIGN_SET[name][1]);
  }
  sign.setAttribute("class", `icon drawn-sign ${colour ? `ink-${colour}` : ""}`);
  return sign;
}

// ---------------- emoji of the studio ----------------
export const ownEmoji = { list: recall("own_emoji")?.data || [], byName: new Map() };
function readOwn(list) {
  ownEmoji.list = list;
  ownEmoji.byName = new Map(list.flatMap(entry => [entry.name, ...entry.former].map(name => [name, entry])));
  setOwnEmoji(ownEmoji.byName);
}
readOwn(ownEmoji.list);

export async function loadOwnEmoji() {
  const { emoji } = await call("own_emoji", {});
  const isChanged = JSON.stringify(emoji) !== JSON.stringify(ownEmoji.list);
  readOwn(emoji);
  remember("own_emoji", emoji);
  return isChanged;
}

const picture = (find, alt, className) => {
  const image = make("img", { alt, class: className, draggable: "false" });
  Promise.resolve(find()).then(id => (id ? imageAddress(id) : Promise.reject(new Error("no file")))).then(address => {
    image.src = address;
  }).catch(() => image.replaceWith(icon("page")));
  return image;
};
export function ownEmojiPicture(name) {
  const entry = ownEmoji.byName.get(name.toLowerCase());
  return entry ? picture(() => entry.file, `:${name}:`, "own-emoji") : document.createTextNode(`:${name}:`);
}

// ---------------- pictures ----------------
// A list of pages asks for the numbers of all its pictures in one question.
const files = new Map();
let waiting = null;
function fileOfPicture(path) {
  const place = path.toLowerCase();
  if (!files.has(place)) {
    waiting ??= { paths: [], answer: new Promise(resolve => setTimeout(async () => {
      const { paths } = waiting;
      waiting = null;
      resolve((await call("sign_files", { paths }).catch(() => ({ files: {} }))).files);
    }, WAIT_MS)) };
    waiting.paths.push(place);
    files.set(place, waiting.answer.then(found => {
      if (!found[place]) {
        files.delete(place);
      }
      return found[place];
    }));
  }
  return files.get(place);
}

// value: the "icon" of a page; path: of that page, a picture is named from it; images: numbers the page already has.
export function drawSign(value, path = "", { className = "sign", images = null } = {}) {
  const sign = readSign(value);
  const place = sign.kind === "picture" ? resolveTarget(sign.path, path)?.path : "";
  const inside = sign.kind === "drawn" ? drawnSign(sign.name, sign.colour) : sign.kind === "own" ? (ownEmoji.byName.has(sign.name.toLowerCase()) ? ownEmojiPicture(sign.name) : icon("page"))
    : sign.kind === "picture" ? picture(() => images?.[place?.toLowerCase()] || (place ? fileOfPicture(place) : ""), "", "sign-picture") : sign.text;
  return make("i", { class: className }, inside);
}
// A picture of a page that is not open: found by its path.
export const pathPicture = (target, from) => {
  const place = resolveTarget(target, from)?.path;
  return picture(() => (place ? fileOfPicture(place) : ""), "", "path-picture");
};
export const pageSign = page => (page.icon ? drawSign(page.icon, page.path) : icon("page"));
// What ":" offers while somebody types: the emoji of the studio by the beginning of their words.
export const findOwnEmoji = typed => ownEmoji.list.filter(entry => [entry.name, ...entry.former, ...entry.words.split(/\s+/)]
  .some(word => word && word.toLowerCase().startsWith(typed.toLowerCase()))).map(({ name }) => ({ sign: `:${name}:`, words: [name] }));
