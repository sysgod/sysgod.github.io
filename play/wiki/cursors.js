// The carets of the others inside the text: a thin line with a name, their chosen words in their colour. The layer lies over the blocks and
// takes no presses. A caret is known by the letter before it (session.mjs), so it stays right while the text around it moves.
import { make } from "./dom.js";
import { placeAt, sourceOf } from "./inline.js";

const NAME_MS = 4000;   // the name goes away when the person does not move: it covers the line above

const COLOURS = ["blue", "green", "purple", "orange", "pink", "red"];
export const colourOf = name => COLOURS[[...name].reduce((sum, letter) => sum + letter.codePointAt(0), 0) % COLOURS.length];

function rectOfCaret(words, letters) {
  const { node, offset } = placeAt(words, letters);
  const range = document.createRange();
  range.setStart(node, Math.min(offset, node.nodeType === Node.TEXT_NODE ? node.data.length : node.childNodes.length));
  range.collapse(true);
  const box = range.getClientRects()[0];
  if (box?.height) {
    return box;
  }
  // An empty line, or a place beside a link that is one whole.
  const near = node.nodeType === Node.ELEMENT_NODE && [node.childNodes[offset], node.childNodes[offset - 1]].find(
    entry => sourceOf.has(entry)
    && entry.getBoundingClientRect);
  const area = (near || words).getBoundingClientRect();
  const line = Number.parseFloat(getComputedStyle(words).lineHeight) || 24;
  return { left: near && near === node.childNodes[offset - 1] ? area.right : area.left, top: area.top, height: near ? area.height : line };
}

function rectsBetween(words, start, end) {
  const range = document.createRange();
  const [from, to] = [placeAt(words, start), placeAt(words, end)];
  range.setStart(from.node, from.offset);
  range.setEnd(to.node, to.offset);
  return [...range.getClientRects()].filter(box => box.width > 1);
}

// options: { holder, editor, session }
export function createCursors({ holder, editor, session }) {
  const layer = make("div", { class: "cursors", "aria-hidden": "true" });
  holder.append(layer);
  let entries = [];
  let isPlanned = false;
  const shownAt = new Map();
  const lastPlaces = new Map();   // connection -> the last place that this page knew

  // place: { start, end, session }. Returns { row, letters, end } or null when this page does not know the letters yet.
  function find(place) {
    if (place?.session !== session.sessionId() || !session.knows(place.start) || !session.knows(place.end)) {
      return null;
    }
    const start = editor.blockAt(session.placeAfter(place.start));
    const end = JSON.stringify(place.start) === JSON.stringify(place.end) ? start : editor.blockAt(session.placeAfter(place.end));
    return start?.row.words?.isConnected && end?.row.words?.isConnected ? { start, end } : null;
  }

  function rectsOf({ start, end }) {
    if (start === end) {
      return [];
    }
    const rows = editor.shownRows();
    const [first, last] = [rows.indexOf(start.row), rows.indexOf(end.row)];
    return rows.slice(first, last + 1).filter(row => row.words?.isConnected).flatMap(row => rectsBetween(row.words,
      row === start.row ? start.letters : 0, row === end.row ? end.letters : editor.lengthOfRow(row)));
  }

  function draw() {
    isPlanned = false;
    const origin = holder.getBoundingClientRect();
    const move = (element, box) => Object.assign(element.style, { left: `${box.left - origin.left}px`, top: `${box.top - origin.top}px`,
      height: `${box.height}px`, ...(box.width === undefined ? {} : { width: `${box.width}px` }) });
    const parts = entries.flatMap(({ connection, name, place, movedAt }) => {
      // The place can come before the letters it stands behind: until then the last known one is shown.
      const spot = find(place) || find(lastPlaces.get(connection));
      if (spot && find(place)) {
        lastPlaces.set(connection, place);
      }
      if (!spot || !spot.end.row.element.offsetParent) {
        shownAt.delete(connection);
        return [];
      }
      shownAt.set(connection, spot);
      const box = rectOfCaret(spot.end.row.words, spot.end.letters);
      const isNew = Date.now() - movedAt < NAME_MS;
      const caret = make("div", { class: `cursor person-${colourOf(name)} ${isNew ? "" : "is-calm"}`, data: { name } },
        make("span", { class: "cursor-name", text: name }));
      move(caret, { left: box.left, top: box.top, height: box.height });
      return [...rectsOf(spot).map(area => {
        const mark = make("div", { class: `cursor-words person-${colourOf(name)}`, data: { name } });
        move(mark, area);
        return mark;
      }), caret];
    });
    layer.replaceChildren(...parts);
  }
  const plan = () => {
    if (!isPlanned) {
      isPlanned = true;
      requestAnimationFrame(draw);
    }
  };
  const watch = new MutationObserver(plan);
  watch.observe(editor.root, { childList: true, characterData: true, subtree: true });
  const size = new ResizeObserver(plan);
  size.observe(holder);
  let calmTimer = 0;

  return {
    // list: [{ connection, name, place, movedAt }]
    show(list) {
      entries = list;
      plan();
      clearTimeout(calmTimer);
      calmTimer = setTimeout(plan, NAME_MS + 50);
    },
    has: connection => shownAt.has(connection), find,
    close() {
      watch.disconnect();
      size.disconnect();
      clearTimeout(calmTimer);
      layer.remove();
    },
  };
}
