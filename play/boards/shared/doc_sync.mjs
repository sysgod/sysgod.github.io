// Several people in one document. A change of the words of a block carries the words it started from (cell.<key>.base), and whoever joins
// it, the service or the page, puts both edits together (doc_marks.mjs mergeLetters).
//
// Enter and Backspace move words from one block into another, so blocks that share words are joined as one text with marks of the borders
// in it. Otherwise a paragraph cut by two people gave its end twice, and what one typed in a paragraph that another was cutting or joining
// stood in the wrong one or was lost (test/docs_merge_gate.mjs). Three cells tell where words went:
//   cell.<key>.base = "stamp~order~children~took|words"   what my edit started from: the place of the block, the blocks begun behind it
//                                                    and the ones joined to it that I saw.
//                                                    Never kept. The stamp makes every base another value, or the page would drop it as a
//                                                    field that has not changed
//   cell.<key>.cut  = <key>       this block was begun right behind that one, with its end or empty
//   cell.<key>.took = <key>.<key> these blocks were joined to this one
import { byPlace, cellField, cellsOf } from "./cells.mjs";
import { blocksOf, placesAfter } from "./doc_blocks.mjs";
import { BORDER, lettersIn, mergeLetters, movedPlace, textOfLetters } from "./doc_marks.mjs";

const BASE = /^cell\.([a-z0-9]{1,12})\.base$/;
const TEXT = /^cell\.(b[a-z0-9]{1,11})\.text$/;
const MOST_TAKEN = 40;
let count = 0;

export const isBase = field => BASE.test(field);
const textField = key => cellField(key, "text");
const keysIn = words => String(words || "").split(".").filter(Boolean);
export const appliedTo = (object, set) => Object.fromEntries(Object.entries({ ...object, ...set }).filter(([, value]) => value !== null));

// ---------------------------------------------------------------- what an edit says about its start

// Map block -> the blocks begun right behind it.
const known = new WeakMap();
function childrenIn(object) {
  let children = known.get(object);
  if (!children) {
    children = new Map();
    for (const [key, { cut, text }] of cellsOf(object)) {
      if (cut && text !== undefined && cut !== key) {
        children.set(cut, [...(children.get(cut) || []), key]);
      }
    }
    known.set(object, children);
  }
  return children;
}

// The chain behind this block up to the ones that were seen: they and what is behind them stay out.
function unseenBehind(object, key, seen) {
  const children = childrenIn(object);
  const found = new Set();
  const waiting = [key];
  while (waiting.length) {
    for (const child of children.get(waiting.pop()) || []) {
      if (!seen.has(child) && !found.has(child) && child !== key) {
        found.add(child);
        waiting.push(child);
      }
    }
  }
  return [...found];
}

function baseOf(object, key, words) {
  count += 1;
  const stamp = `${Date.now().toString(36)}${count}`;
  const about = object ? `~${object[cellField(key, "order")] ?? ""}~${(childrenIn(object).get(key) || []).join(".")}~${
    object[cellField(key, "took")] ?? ""}` : "";
  return { [cellField(key, "base")]: `${stamp}${about}|${words}` };
}

// An edit without the second part comes from an older page or an agent: it is taken as one that knows of every block.
function readBase(value) {
  const base = String(value ?? "");
  const border = base.indexOf("|");
  const [, order, children, took] = base.slice(0, Math.max(0, border)).split("~");
  return { words: base.slice(border + 1), order: order ? Number(order) : undefined, took: keysIn(took),
    known: children === undefined ? null : new Set(keysIn(children)) };
}

// The fields for new words of a block. object: the document these words were seen in.
export const wordsSet = (key, before, after, object = null) => ({ [textField(key)]: after, ...baseOf(object, key, before) });

// Blocks go away; `taker` = the block that has their words now. seen(key): the words as they were seen here.
export function goneSet(object, fields, keys, { taker = "", seen = key => String(object[textField(key)] ?? "") } = {}) {
  const taken = keys.flatMap(key => [key, ...keysIn(object[cellField(key, "took")])]);
  const bases = keys.filter(key => object[textField(key)] !== undefined).map(key => baseOf(object, key, seen(key)));
  return { ...fields, ...unchained(object, keys, taker), ...Object.assign({}, ...bases),
    ...(taker ? { [cellField(taker, "took")]: joinedKeys(object[cellField(taker, "took")], taken) } : {}) };
}

// The chain without these blocks: who stood behind them stands behind the one before them.
export function unchained(object, keys, taker = "") {
  const gone = new Set(keys);
  const set = {};
  for (const key of keys) {
    let parent = taker || key;
    for (let i = 0; gone.has(parent) && i <= gone.size; i++) {
      parent = object[cellField(parent, "cut")];
    }
    for (const child of (childrenIn(object).get(key) || []).filter(other => !gone.has(other) && other !== parent)) {
      set[cellField(child, "cut")] = parent && !gone.has(parent) ? parent : null;
    }
  }
  return set;
}

// New blocks right behind `behind`: each names the one before it, and `behind` is told as it was seen, so that the place is found again
// when somebody cuts that block at the same moment.
export function chained(object, keys, behind) {
  if (!keys.length || object[textField(behind)] === undefined) {
    return {};
  }
  const set = baseOf(object, behind, String(object[textField(behind)]));
  keys.forEach((key, index) => {
    set[cellField(key, "cut")] = keys[index - 1] || behind;
  });
  (childrenIn(object).get(behind) || []).forEach(child => {
    set[cellField(child, "cut")] = keys.at(-1);
  });
  return set;
}

const joinedKeys = (before, more) => [...new Set([...keysIn(before), ...more])].slice(-MOST_TAKEN).join(".");

export function hasBase(set) {
  return Object.keys(set).some(isBase);
}

// ---------------------------------------------------------------- joining

const lettersOf = pieces => pieces.flatMap(({ key, text }) => [{ text: BORDER + key, style: "" }, ...lettersIn(text)]);

// Letters with borders -> [{ key, text }]; what stands before the first border belongs to nobody yet.
function piecesOf(letters) {
  const pieces = [{ key: "", letters: [] }];
  for (const letter of letters) {
    if (letter.text[0] === BORDER) {
      pieces.push({ key: letter.text.slice(1), letters: [] });
    } else {
      pieces.at(-1).letters.push(letter);
    }
  }
  return pieces.map(({ key, letters: own }) => ({ key, text: textOfLetters(own) }));
}

const isSamePieces = (first, second) => first.length === second.length
  && first.every(({ key, text }, index) => key === second[index].key && text === second[index].text);

// Edited blocks that share words by this change or by what others have done meanwhile: [{ bases: [key], fresh: [key], theirs: [key] }].
function regionsOf(current, set, bases) {
  const cells = cellsOf(current);
  const isHere = key => cells.get(key)?.text !== undefined;
  const takers = new Map([...cells].filter(([, cell]) => cell.text !== undefined).flatMap(([key, { took }]) => keysIn(took)
    .map(taken => [taken, key])));
  const regions = [];
  const regionWith = keys => {
    const found = regions.filter(region => keys.some(key => region.all.has(key)));
    const joined = { all: new Set([...keys, ...found.flatMap(region => [...region.all])]) };
    found.forEach(region => regions.splice(regions.indexOf(region), 1));
    regions.push(joined);
  };
  // Whoever edits a block has seen every block that this edit speaks of.
  const seen = new Set([...bases].flatMap(([key, { known }]) => [key, ...known || []]));
  for (const [key, { known }] of bases) {
    const holder = isHere(key) ? key : known && takers.get(key);
    const others = holder && known ? unseenBehind(current, holder, seen) : [];
    regionWith([key, ...(holder ? [holder] : []), ...others]);
  }
  for (const [field, value] of Object.entries(set)) {
    const [, key, name] = field.split(".");
    const isText = typeof set[textField(key)] === "string";
    if (name === "cut" && isText && !bases.has(key) && (bases.has(value) || typeof set[textField(value)] === "string")) {
      regionWith([key, value]);
    } else if (name === "took" && isText) {
      regionWith([key, ...keysIn(value).filter(taken => bases.has(taken))]);
    }
  }
  return regions.map(({ all }) => ({ bases: [...all].filter(key => bases.has(key)),
    fresh: [...all].filter(key => !bases.has(key) && typeof set[textField(key)] === "string"),
    theirs: [...all].filter(isHere) })).filter(region => region.bases.length);
}

// current: the object as it is now. Returns the set without bases (with the fields of other blocks whose words it moves), what was read for
// each joined field, and `moves`: [{ before, after }] pieces of text as the edit had them and as they are now, for the caret.
export function joinTexts(current, given) {
  const bases = new Map(Object.keys(given).filter(isBase).map(field => [field.match(BASE)[1], readBase(given[field])]));
  // Words that stayed as they were are left out on the way (store.mjs edit): a base alone says "seen, not changed".
  const set = { ...Object.fromEntries([...bases].map(([key, { words }]) => [textField(key), words])), ...given };
  const joined = Object.fromEntries(Object.entries(set).filter(([field]) => !isBase(field)));
  const read = new Map();
  const moves = [];
  if (!bases.size) {
    return { set: joined, read, moves };
  }
  const wrote = [];
  const drop = key => Object.keys(joined).filter(field => field.split(".")[1] === key).forEach(field => delete joined[field]);
  for (const region of regionsOf(current, set, bases)) {
    const orderOf = key => set[cellField(key, "order")] ?? bases.get(key)?.order ?? current[cellField(key, "order")];
    const seenOrder = key => bases.get(key)?.order ?? current[cellField(key, "order")];
    const lost = region.bases.filter(key => !region.theirs.includes(key)
      && !region.theirs.some(other => keysIn(current[cellField(other, "took")]).includes(key)));
    const base = region.bases.map(key => ({ key, text: bases.get(key).words, order: seenOrder(key) })).sort(byPlace);
    const mine = [...region.bases, ...region.fresh].filter(key => typeof set[textField(key)] === "string")
      .map(key => ({ key, text: set[textField(key)], order: orderOf(key) })).sort(byPlace);
    const theirs = [...region.theirs.map(key => ({ key, text: String(current[textField(key)]), order: current[cellField(key, "order")] })),
      // Taken away by somebody meanwhile: joined as if it were still there, and it stays away when nothing was written in it.
      ...lost.map(key => ({ key, text: bases.get(key).words, order: seenOrder(key) }))].sort(byPlace);
    const holders = new Map();
    const hasGrown = key => bases.get(key).known && (!region.theirs.includes(key) || keysIn(current[cellField(key, "took")])
      .some(taken => !bases.has(taken) && !bases.get(key).took.includes(taken)));
    const isMineOnly = isSamePieces(theirs, base);
    const isTheirsOnly = isSamePieces(mine, base);
    const after = isMineOnly ? mine : isTheirsOnly ? theirs : joinPieces(base, mine, theirs, { hasGrown, holders });
    const kept = new Set(after.map(piece => piece.key));
    for (const { key, text } of after) {
      const before = current[textField(key)];
      const isLost = lost.includes(key);
      const isUnwritten = isLost && text === bases.get(key).words && (!current.body || set[textField(key)] === undefined);
      if (isUnwritten) {
        drop(key);
        continue;
      }
      if (isTheirsOnly && !isLost) {
        delete joined[textField(key)];
        continue;
      }
      if (set[textField(key)] === null) {
        drop(key);   // I took it away, but somebody has written in it: only what was there before goes
      }
      if (isLost && bases.get(key).order !== undefined && joined[cellField(key, "order")] === undefined) {
        joined[cellField(key, "order")] = bases.get(key).order;
      }
      if (typeof set[textField(key)] === "string" || text !== before) {
        joined[textField(key)] = text;
        read.set(textField(key), { read: before === undefined ? bases.get(key)?.words ?? null : String(before), wrote: text });
      }
    }
    for (const { key } of [...theirs, ...mine].filter(piece => !kept.has(piece.key))) {
      drop(key);
      if (current[textField(key)] !== undefined) {
        Object.keys(current).filter(field => field.startsWith(`cell.${key}.`)).forEach(field => joined[field] = null);
      }
    }
    keepTraces(current, set, joined, { after, region, holders });
    region.fresh.length && wrote.push(after.map(({ key }) => ({ key, isFresh: region.fresh.includes(key) })));
    isSamePieces(mine, after) || moves.push({ before: mine, after });
  }
  return { set: keepOrder(current, joined, wrote), read, moves };
}

// hasGrown(key): others have joined this block with its neighbours since; what I typed at its end stands before the words of the next one.
// holders: filled with the piece that has the words of every block that is gone.
function joinPieces(base, mine, theirs, { hasGrown, holders }) {
  const mineFirstAt = new Set();
  const places = [];
  const borders = [];
  let end = 0;
  for (const piece of base) {
    borders.push(end);
    end += lettersIn(piece.text).length + 1;
    hasGrown(piece.key) && mineFirstAt.add(end);
  }
  const letters = mergeLetters(...[base, mine, theirs].map(lettersOf), { mineFirstAt, places });
  const [head, ...pieces] = piecesOf(letters);
  // Both have taken the first border away, and there are still words: they stay where they were.
  const after = head.text ? [{ key: base[0].key, text: head.text }, ...pieces.filter(piece => piece.key !== base[0].key)] : pieces;
  base.forEach(({ key }, index) => {
    const before = letters.slice(0, places[borders[index]]).findLast(letter => letter.text[0] === BORDER);
    holders.set(key, before?.text.slice(1) || after[0]?.key);
  });
  return after;
}

// Who began behind whom and who has whose words, after both edits.
function keepTraces(current, set, joined, { after, region, holders }) {
  const isKept = key => after.some(piece => piece.key === key);
  const taker = key => Object.keys(set).find(field => field.endsWith(".took") && keysIn(set[field]).includes(key))?.split(".")[1];
  const gone = [...new Set([...region.theirs, ...region.bases])].filter(key => !isKept(key));
  const taken = new Map(after.map(({ key }) => [key, []]));
  for (const key of gone) {
    const holder = holders.get(key) || taker(key);
    // A block that goes takes along what it had taken itself. One that is only taken away has no holder.
    if (isKept(holder) && (taker(key) || !region.theirs.includes(key))) {
      taken.get(holder).push(key, ...[current, set].flatMap(fields => keysIn(fields[cellField(key, "took")])));
    }
  }
  const moved = new Set([...taken.values()].flat());
  after.forEach(({ key }, index) => {
    // The chain follows the joined text: whoever knows only the piece before finds every word that was once in it.
    const cut = cellField(key, "cut");
    if (index && (set[cut] ?? current[cut]) && current[cut] !== after[index - 1].key) {
      joined[cut] = after[index - 1].key;
    }
    const took = cellField(key, "took");
    const others = [...keysIn(current[took]), ...keysIn(joined[took])].filter(other => !moved.has(other));
    const all = joinedKeys(others.join("."), taken.get(key));
    if (all !== (joined[took] ?? current[took] ?? "")) {
      joined[took] = all || null;
    }
  });
}

// Two people have put blocks at one place: mine stand where the joined words say. wrote: the pieces of every region in their order.
function keepOrder(current, joined, wrote) {
  let set = joined;
  for (const pieces of wrote) {
    pieces.forEach(({ key, isFresh }, index) => {
      if (!isFresh || !index) {
        return;
      }
      const next = appliedTo(current, set);
      const keys = blocksOf(next).map(block => block.key);
      const [behind, place] = [pieces[index - 1].key, key].map(name => keys.indexOf(name));
      // Also before the block that I have seen right behind it: that one may stand elsewhere by now.
      const later = [...pieces.slice(index + 1).map(piece => piece.key), ...childrenIn(next).get(key) || []];
      const isRight = place > behind && later.every(other => keys.indexOf(other) > place);
      if (!isRight && behind >= 0) {
        set = { ...set, ...placesAfter(next, [key], pieces[index - 1].key) };
      }
    });
  }
  return set;
}

// Where a caret stands after the joining: { key, place }, or null when this block was not touched.
export function movedCaret(moves, { key, place }) {
  const move = moves.find(({ before }) => before.some(piece => piece.key === key));
  if (!move) {
    return null;
  }
  const [before, after] = [lettersOf(move.before), lettersOf(move.after)];
  let left = movedPlace(before, after, before.findIndex(letter => letter.text === BORDER + key) + 1 + place);
  for (const piece of move.after) {
    const { length } = lettersIn(piece.text);
    if (left <= length + 1) {
      return { key: piece.key, place: Math.max(0, left - 1) };
    }
    left -= length + 1;
  }
  return null;
}

// ---------------------------------------------------------------- back

// Undo of my words: only my own edit is taken back, what others have written since stays. mine = my change, set = the same fields as they
// were before it. Returns { set, keys }: what to write now, and the blocks that come or go by it as a whole.
export function undoWords(current, mine, set) {
  const fields = Object.keys(mine).filter(field => TEXT.test(field) && mine[field] !== undefined);
  if (!fields.some(field => isBase(field.replace(/text$/, "base")) && mine[field.replace(/text$/, "base")] !== undefined)) {
    return { set: {}, keys: [] };
  }
  const back = {};
  const keys = [];
  const madeFrom = parent => fields.map(field => field.split(".")[1]).filter(key => mine[cellField(key, "cut")] === parent);
  const takerOf = key => fields.map(field => field.split(".")[1]).find(other => keysIn(mine[cellField(other, "took")]).includes(key));
  for (const field of fields) {
    const [, key] = field.split(".");
    const [after, before] = [mine[field], set[field]];
    const own = Object.fromEntries(Object.keys(set).filter(name => name.startsWith(`cell.${key}.`) && !isBase(name))
      .map(name => [name, set[name]]));
    if (typeof after === "string") {
      if (typeof before !== "string" && current[field] === undefined) {
        continue;   // a block of mine that is gone already
      }
      const known = [...new Set([...readBase(mine[cellField(key, "base")]).known || [], ...madeFrom(key)])];
      const order = mine[cellField(key, "order")] ?? readBase(mine[cellField(key, "base")]).order ?? current[cellField(key, "order")] ?? "";
      const took = mine[cellField(key, "took")] ?? current[cellField(key, "took")] ?? "";
      Object.assign(back, typeof before === "string" ? { [field]: before } : own,
        { [cellField(key, "base")]: `back~${order}~${known.join(".")}~${took}|${after}` });
      const parent = mine[cellField(key, "cut")];
      if (typeof before !== "string" && typeof mine[textField(parent)] === "string") {
        back[cellField(parent, "took")] = joinedKeys(back[cellField(parent, "took")], [key]);
      }
      typeof before === "string" || keys.push(key);
    } else if (typeof before === "string") {
      const taker = takerOf(key);
      if (current[field] === undefined) {
        Object.assign(back, own, taker ? { [cellField(key, "cut")]: taker } : {});
        keys.push(key);
      }
    }
  }
  // The same as an edit that starts from what is seen now.
  const { set: wanted } = joinTexts(current, back);
  const now = {};
  for (const [field, value] of Object.entries(wanted)) {
    const [, key] = field.split(".");
    const isText = TEXT.test(field);
    if (isText && current[field] !== undefined && value !== current[field]) {
      Object.assign(now, baseOf(current, key, String(current[field])));
    }
    if (value !== (current[field] ?? null)) {
      now[field] = value;
    }
  }
  return { set: now, keys };
}
