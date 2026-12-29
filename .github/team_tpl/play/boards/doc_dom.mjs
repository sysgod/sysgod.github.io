// Blocks of a document as nodes of the page and back: what a run of words looks like, which letter a place in the page means. The editor
// (doc_editor.mjs) and the page of a shared document (format_viewer.mjs) show the same list.
import { fillColor, lettersOn, strongColor } from "./shared/colors.mjs";
import { blocksOf, numbersOf, SILENT_KINDS } from "./shared/doc_blocks.mjs";
import { isChip, marksOf, runsIn, textOfLetters } from "./shared/doc_marks.mjs";
import { chipText, embedSize } from "./shared/doc_layout.mjs";
import { partsOf } from "./shared/draw.mjs";
import { element } from "./dom.mjs";
import { paintParts } from "./paint.mjs";

const FLAGS = ["bold", "italic", "underline", "strike", "code", "link", "talk", "added", "removed"];
const BULLETS = ["•", "◦", "▪"];
const REPAINT_MS = 400;
const nameIn = who => who.split("~")[1] || "Кто-то";

function spanOf({ text, style, marks }, { theme, isOpenTalk = () => true }) {
  const chip = isChip(style);
  const span = element("span", { "data-style": style, class: FLAGS.filter(name => marks[name]
    && (name !== "talk" || isOpenTalk(marks.talk)))
    .map(name => `m-${name}`).concat(chip ? "docchip" : []).join(" ") }, chip ? chipText({ text, marks }) : text);
  if (chip) {
    span.contentEditable = "false";
    span.dataset.text = text;
  }
  if (marks.highlight) {
    const fill = fillColor(marks.highlight);
    Object.assign(span.style, { background: fill, color: lettersOn(fill) });
  } else if (marks.color) {
    span.style.color = strongColor(marks.color, theme);
  }
  if (marks.added || marks.removed) {
    span.title = `${nameIn(marks.added || marks.removed)} предлагает ${marks.added ? "добавить" : "убрать"}`;
  } else if (marks.link) {
    span.title = `${marks.link} (Ctrl + нажатие открывает)`;
  }
  return span;
}

export function fillText(node, text, look) {
  const runs = runsIn(text);
  const last = runs[runs.length - 1];
  // An empty line, or one after the last break, has a height only with a node in it.
  const needsEnd = !last || last.text.endsWith("\n") || isChip(last.style);
  node.replaceChildren(...runs.map(run => (run.style ? spanOf(run, look) : document.createTextNode(run.text))),
    ...(needsEnd ? [document.createElement("br")] : []));
  node.shown = text;
}

// Calls visit(node, letters) for every text, chip and break of a block; visit returns true to stop.
function walk(block, visit) {
  const inside = (parent, style) => {
    for (const child of parent.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (visit(child, [...child.data].map(text => ({ text, style })))) {
          return true;
        }
      } else if (child.nodeName === "BR") {
        const isFiller = child === block.lastChild;
        if (!isFiller && visit(child, [{ text: "\n", style }])) {
          return true;
        }
      } else if (child.dataset?.text !== undefined) {
        if (visit(child, [{ text: child.dataset.text, style: child.dataset.style }])) {
          return true;
        }
      } else if (inside(child, child.dataset?.style ?? style)) {
        return true;
      }
    }
    return false;
  };
  inside(block, "");
}

export function readLetters(block) {
  const letters = [];
  walk(block, (_, found) => {
    letters.push(...found);
  });
  return letters;
}

export const readText = block => textOfLetters(readLetters(block));

// How many letters stand before a place of the page.
export function placeIn(block, node, offset) {
  const before = document.createRange();
  before.setStart(block, 0);
  before.setEnd(node, offset);
  let place = 0;
  walk(block, (child, letters) => {
    if (child === node) {
      place += child.nodeType === Node.TEXT_NODE ? [...child.data.slice(0, offset)].length : 0;
      return true;
    }
    const end = [...child.parentNode.childNodes].indexOf(child) + 1;
    if (before.comparePoint(child.parentNode, end) > 0) {
      return true;
    }
    place += letters.length;
    return false;
  });
  return place;
}

export function pointAt(block, place) {
  let left = place;
  let found = null;
  walk(block, (node, letters) => {
    if (left <= letters.length && node.nodeType === Node.TEXT_NODE) {
      found = [node, letters.slice(0, left).map(letter => letter.text).join("").length];
      return true;
    }
    if (left === 0) {
      found = [node.parentNode, [...node.parentNode.childNodes].indexOf(node)];
      return true;
    }
    left -= letters.length;
    if (left === 0) {
      // Behind a person or a day; a text that follows is a better place.
      found = [node.parentNode, [...node.parentNode.childNodes].indexOf(node) + 1];
      return !(node.nextSibling?.nodeType === Node.TEXT_NODE);
    }
    return false;
  });
  return found || [block, 0];
}

// ---------------------------------------------------------------- the list of blocks

// look: { theme(), objects(), picture(id) -> image or null, isOpenTalk(id) }
export class BlockList {
  constructor(root, look) {
    this.root = root;
    this.look = look;
    this.nodes = new Map();
  }

  // skip(key): a block somebody is composing a letter in right now stays as it is.
  show(object, { textOf = block => block.text, skip = () => false } = {}) {
    const blocks = blocksOf(object);
    const numbers = numbersOf(blocks);
    const alive = new Set(blocks.map(block => block.key));
    this.nodes.forEach((node, key) => {
      if (!alive.has(key)) {
        node.remove();
        this.nodes.delete(key);
      }
    });
    let before = null;
    for (const block of blocks) {
      const isSilent = SILENT_KINDS.includes(block.kind);
      let node = this.nodes.get(block.key);
      if (!node || (node.dataset.kind !== block.kind && (isSilent || SILENT_KINDS.includes(node.dataset.kind)))) {
        const fresh = element("div", { "data-key": block.key, ...(isSilent ? { contenteditable: "false" } : {}) });
        node?.replaceWith(fresh);
        node = fresh;
        this.nodes.set(block.key, node);
      }
      this.dress(node, block, numbers.get(block.key));
      const wanted = before ? before.nextSibling : this.root.firstChild;
      if (wanted !== node) {
        this.root.insertBefore(node, wanted);
      }
      before = node;
      if (block.kind === "embed") {
        this.paintEmbed(node, block);
      } else if (!isSilent && !skip(block.key)) {
        const text = textOf(block);
        if (node.shown !== text || node.wasTheme !== this.look.theme()) {
          fillText(node, text, { theme: this.look.theme(), isOpenTalk: this.look.isOpenTalk });
          node.wasTheme = this.look.theme();
        }
      }
    }
    return blocks;
  }

  dress(node, { kind, level, done, icon, plus }, number) {
    node.dataset.kind = kind;
    const isChosen = node.classList.contains("is-chosen");
    node.className = `docblock k-${kind}${plus ? " is-plus" : ""}${isChosen ? " is-chosen" : ""}`;
    node.style.setProperty("--level", level);
    const mark = { bullet: BULLETS[level % BULLETS.length], number: `${number}.`, check: done ? "☑" : "☐", callout: icon || "💡" }[kind];
    if (mark) {
      node.dataset.mark = mark;
    } else {
      delete node.dataset.mark;
    }
    node.classList.toggle("is-done", kind === "check" && !!done);
    node.title = plus ? `${nameIn(plus)} предлагает этот блок` : "";
  }

  paintEmbed(node, block) {
    const objects = this.look.objects();
    const thing = objects.get(block.ref);
    const theme = this.look.theme();
    const width = Math.max(120, this.root.clientWidth - 2);
    if (node.painted === thing && node.paintedTheme === theme && node.paintedWidth === width && thing) {
      return;
    }
    Object.assign(node, { painted: thing, paintedTheme: theme, paintedWidth: width });
    if (!thing) {
      node.replaceChildren(element("p", { class: "docgone" }, "Этой вещи больше нет на доске"));
      return;
    }
    const size = embedSize(block, width);
    const scale = Math.min(size.scale, size.width / thing.width, size.height / thing.height);
    const sharp = Math.min(3, devicePixelRatio * 1.5);
    const canvas = element("canvas", { width: Math.round(size.width * sharp), height: Math.round(size.height * sharp), role: "img",
      "aria-label": thing.alt || thing.text || "Вещь с доски", style: `width:${size.width}px;height:${size.height}px` });
    node.replaceChildren(canvas);
    let isWaiting = false;
    const pictures = id => {
      const image = this.look.picture(id);
      isWaiting ||= !image;
      return image;
    };
    const paint = () => {
      const context = canvas.getContext("2d");
      context.setTransform(scale * sharp, 0, 0, scale * sharp, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      isWaiting = false;
      paintParts(context, partsOf({ ...thing, x: 0, y: 0, inDoc: undefined }, { objects, theme }), { zoom: 1, pictures, smallest: 0 });
      if (isWaiting && canvas.isConnected) {
        setTimeout(paint, REPAINT_MS);
      }
    };
    paint();
  }
}

export const marksAt = node => marksOf(node.closest?.("[data-style]")?.dataset.style || "");
