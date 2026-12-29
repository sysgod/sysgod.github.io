// One text that several people change at once. Every letter has a name that never changes (writer, number), a deleted letter only becomes
// invisible, so the same changes give the same text on every device, in whatever order they come. No page and no network in here:
// session.mjs carries the changes, test/cotext_gate.mjs proves that all the texts meet.
//
// A piece is a run of letters typed one after another. Its place is given by the letters it was typed between (left, right).
// Two kinds of change:  ["i", number, left, right, text, time, field]   letters were added
//                          behind the field a batch [from, to]: words out of the versions from..to of the page. When several people
//                          have laid the same versions in, the words of one of them are seen
//                       ["f", isOn, time, [[writer, number, length]]]   letters were hidden or shown again; the later time wins
// A field is a value that is changed as a whole (a cell, a tick, the mark of a list): of several values set at once the latest one is seen.
const SEED = "@";
const STEP_LIMIT = 200;
const GROUP_MS = 1200;
// One message of a live room is short: long words and long lists travel in parts.
const TEXT_PART = 2400;
const RANGE_PART = 300;

const isSameId = (first, second) => first === second || (!!first && !!second && first[0] === second[0] && first[1] === second[1]);
const isLater = (first, second) => first[0] > second[0] || (first[0] === second[0] && first[1] > second[1]);
const lastIdOf = piece => [piece.writer, piece.number + piece.text.length - 1];

// How far the ranges lead from `from` on without a gap.
function reachOf(ranges, from) {
  let reached = from;
  for (const range of [...ranges].sort((first, second) => first[0] - second[0])) {
    reached = range[0] <= reached ? Math.max(reached, range[1]) : reached;
  }
  return reached;
}

// batches: Map writer -> [[from, to]]. Returns a check: are the words of this batch seen?
function chooseBatches(batches) {
  const covers = (writer, [from, to]) => reachOf(batches.get(writer), from) >= to;
  const hidden = new Set();
  for (const [writer, ranges] of batches) {
    for (const range of ranges) {
      const isBeaten = [...batches.keys()].some(other => other !== writer && covers(other, range) && (other < writer
        || batches.get(other).some(theirs => theirs[0] < range[1] && theirs[1] > range[0] && !covers(writer, theirs))));
      if (isBeaten) {
        hidden.add(`${writer} ${range}`);
      }
    }
  }
  return piece => !hidden.has(`${piece.writer} ${piece.batch}`);
}

export function createText(seedText, me) {
  const pieces = new Map();   // writer -> pieces by number
  const log = new Map();      // writer -> its changes, the first one has the number 1
  const waiting = [];         // changes that came before the letters they speak of
  let first = null;
  let time = 0;
  let nextNumber = 0;
  let shown = null;

  // ---------------- pieces ----------------
  const listOf = writer => {
    if (!pieces.has(writer)) {
      pieces.set(writer, []);
    }
    return pieces.get(writer);
  };

  function indexOf(list, number) {
    let low = 0;
    let high = list.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const piece = list[middle];
      if (number < piece.number) {
        high = middle - 1;
      } else if (number >= piece.number + piece.text.length) {
        low = middle + 1;
      } else {
        return middle;
      }
    }
    return -1;
  }

  const pieceAt = ([writer, number]) => {
    const list = pieces.get(writer) || [];
    return list[indexOf(list, number)] || null;
  };

  // The piece becomes two, the second one starts with the letter `at`. Returns the second one.
  function split(piece, at) {
    const rest = { ...piece, number: piece.number + at, text: piece.text.slice(at), left: [piece.writer, piece.number + at - 1],
      before: piece, after: piece.after };
    piece.text = piece.text.slice(0, at);
    if (piece.after) {
      piece.after.before = rest;
    }
    piece.after = rest;
    const list = listOf(piece.writer);
    list.splice(list.indexOf(piece) + 1, 0, rest);
    shown = null;
    return rest;
  }

  const startAt = id => {
    const piece = pieceAt(id);
    return piece.number === id[1] ? piece : split(piece, id[1] - piece.number);
  };
  const endAt = id => {
    const piece = pieceAt(id);
    if (id[1] < piece.number + piece.text.length - 1) {
      split(piece, id[1] - piece.number + 1);
    }
    return piece;
  };

  function put(piece, before) {
    piece.before = before;
    piece.after = before ? before.after : first;
    if (piece.after) {
      piece.after.before = piece;
    }
    if (before) {
      before.after = piece;
    } else {
      first = piece;
    }
    const list = listOf(piece.writer);
    const isPlainNext = before && before === list[list.length - 1] && before.isOn && !before.field && !piece.field && before.batch === piece.batch
      && before.number + before.text.length === piece.number && isSameId(piece.left, lastIdOf(before)) && isSameId(piece.right, before.right)
      && !before.time[0];
    if (isPlainNext) {
      before.text += piece.text;
      before.after = piece.after;
      if (piece.after) {
        piece.after.before = before;
      }
    } else {
      list.push(piece);
    }
    shown = null;
  }

  // Who goes on with an own word stands before the one who began to write behind that word.
  const isAhead = (other, piece) => {
    const [first, second] = [other, piece].map(({ writer, left }) => !!left && left[0] === writer);
    return first === second ? other.writer < piece.writer : first;
  };

  // Where new letters stand among letters that others typed at the same place: the YATA rule, no two runs get mixed.
  function integrate(piece) {
    let before = piece.left ? endAt(piece.left) : null;
    const right = piece.right ? startAt(piece.right) : null;
    const seen = new Set();
    let unsure = new Set();
    for (let other = before ? before.after : first; other && other !== right; other = other.after) {
      seen.add(other);
      unsure.add(other);
      if (isSameId(piece.left, other.left)) {
        if (isAhead(other, piece)) {
          before = other;
          unsure = new Set();
        } else if (isSameId(piece.right, other.right)) {
          break;
        }
      } else if (other.left && seen.has(pieceAt(other.left))) {
        if (!unsure.has(pieceAt(other.left))) {
          before = other;
          unsure = new Set();
        }
      } else {
        break;
      }
    }
    put(piece, before);
  }

  // ---------------- changes ----------------
  const lengthOf = writer => {
    const list = pieces.get(writer);
    const last = list?.[list.length - 1];
    return last ? last.number + last.text.length : 0;
  };
  const has = id => !id || id[1] < lengthOf(id[0]);

  const isReady = ([kind, ...given]) => (kind === "i" ? has(given[1] || null) && has(given[2] || null)
    : given[2].every(([writer, number, length]) => has([writer, number + length - 1])));
  // Changes come from other devices: one that makes no sense is counted and left out, the same way everywhere.
  const isId = id => id === 0 || (Array.isArray(id) && typeof id[0] === "string" && Number.isInteger(id[1]) && id[1] >= 0);
  const isBatch = batch => Array.isArray(batch) && batch.length === 2 && batch.every(Number.isFinite);
  const isSound = change => Array.isArray(change) && (change[0] === "i"
    ? Number.isInteger(change[1]) && isId(change[2]) && isId(change[3]) && typeof change[4] === "string" && change[4] !== ""
      && Number.isFinite(change[5])
    : change[0] === "f" && Number.isFinite(change[2]) && Array.isArray(change[3])
      && change[3].every(range => isId(range) && range !== 0 && Number.isInteger(range[2]) && range[2] > 0));

  function carryOut(writer, [kind, ...given]) {
    if (kind === "i") {
      const [number, left, right, text, at, field, batch] = given;
      time = Math.max(time, at);
      integrate({ writer, number, text, left: left || null, right: right || null, isOn: true, time: [0, ""], born: [at, writer],
        field: field || "", batch: isBatch(batch) ? batch : null, before: null, after: null });
      return;
    }
    const [isOn, at, ranges] = given;
    time = Math.max(time, at);
    for (const [owner, number, length] of ranges) {
      for (let done = 0; done < length;) {
        const piece = startAt([owner, number + done]);
        const size = Math.min(piece.text.length, length - done);
        if (size < piece.text.length) {
          split(piece, size);
        }
        if (isLater([at, writer], piece.time)) {
          piece.time = [at, writer];
          piece.isOn = !!isOn;
        }
        done += size;
      }
    }
    shown = null;
  }

  const countOf = writer => log.get(writer)?.length || 0;
  function take(writer, change) {
    if (!log.has(writer)) {
      log.set(writer, []);
    }
    log.get(writer).push(change);
    if (isSound(change) && (change[0] !== "i" || change[1] === lengthOf(writer))) {
      carryOut(writer, change);
    }
  }

  // ---------------- what is seen ----------------
  function look() {
    if (shown) {
      return shown;
    }
    const latest = new Map();
    const batches = new Map();
    for (let piece = first; piece; piece = piece.after) {
      if (piece.batch) {
        batches.set(piece.writer, [...(batches.get(piece.writer) || []).filter(range => range !== piece.batch), piece.batch]);
      }
      if (piece.field && piece.isOn && (!latest.has(piece.field) || isLater(piece.born, latest.get(piece.field)))) {
        latest.set(piece.field, piece.born);
      }
    }
    const isSeen = batches.size > 1 ? chooseBatches(batches) : () => true;
    const list = [];
    const parts = [];
    let at = 0;
    for (let piece = first; piece; piece = piece.after) {
      if (piece.isOn && (!piece.batch || isSeen(piece)) && (!piece.field || isSameId(piece.born, latest.get(piece.field)))) {
        list.push({ piece, at });
        parts.push(piece.text);
        at += piece.text.length;
      }
    }
    shown = { list, batches, text: parts.join("") };
    return shown;
  }

  // Up to which version everything after `from` has been laid in by somebody.
  const reachedFrom = from => reachOf([...look().batches.values()].flat(), from);

  function entryAt(offset) {
    const { list } = look();
    let low = 0;
    let high = list.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (offset < list[middle].at) {
        high = middle - 1;
      } else if (offset >= list[middle].at + list[middle].piece.text.length) {
        low = middle + 1;
      } else {
        return list[middle];
      }
    }
    return null;
  }
  const idAt = offset => {
    const entry = entryAt(offset);
    return entry && [entry.piece.writer, entry.piece.number + offset - entry.at];
  };

  // The place right after a letter, also when the letter is not seen any more.
  function placeAfter(id) {
    if (!id || !has(id)) {
      return 0;
    }
    const places = new Map(look().list.map(({ piece, at }) => [piece, at]));
    const own = pieceAt(id);
    if (places.has(own)) {
      return places.get(own) + id[1] - own.number + 1;
    }
    for (let piece = own.before; piece; piece = piece.before) {
      if (places.has(piece)) {
        return places.get(piece) + piece.text.length;
      }
    }
    return 0;
  }

  // ---------------- own changes and the way back ----------------
  let steps = [];
  let undone = [];
  let step = null;
  let batch = null;
  const news = [];

  function say(change) {
    take(me, change);
    news.push([me, countOf(me), change]);
  }

  function rangesOf(from, to) {
    const ranges = [];
    for (const { piece, at } of look().list) {
      const start = Math.max(from, at);
      const end = Math.min(to, at + piece.text.length);
      if (start < end) {
        ranges.push([piece.writer, piece.number + start - at, end - start]);
      }
    }
    return ranges;
  }

  // Values that lost to the ones in from..to go together with them, else they would come up in their place.
  function beatenBeside(from, to) {
    const { list } = look();
    const fields = new Set(list.filter(({ piece, at }) => piece.field && at < to && at + piece.text.length > from)
      .map(({ piece }) => piece.field));
    if (!fields.size) {
      return [];
    }
    const seen = new Set(list.map(({ piece }) => piece));
    const beaten = [];
    for (let piece = first; piece; piece = piece.after) {
      if (piece.isOn && fields.has(piece.field) && !seen.has(piece)) {
        beaten.push([piece.writer, piece.number, piece.text.length]);
      }
    }
    return beaten;
  }

  // The name of a value: the first letter it ever had, or the letter behind an empty one. Two people who set it at once name it the same.
  function fieldAt(from, to, follower) {
    const field = from < to ? entryAt(from).piece.field || `o${idAt(from).join(".")}` : `r${follower ? follower.join(".") : "end"}`;
    const isElsewhere = look().list.some(({ piece, at }) => piece.field === field && (at < from || at + piece.text.length > to));
    return isElsewhere ? `n${me}.${nextNumber}` : field;
  }

  // Letters from..to become `text`. isField: the value is replaced as a whole.
  function change(from, to, text, isField = false) {
    const old = look().text.slice(from, to);
    if (old === text) {
      return;
    }
    const left = from ? idAt(from - 1) : null;
    const next = left ? endAt(left).after : first;
    const right = next ? [next.writer, next.number] : null;
    const follower = idAt(to);
    const field = isField ? fieldAt(from, to, follower) : "";
    const hidden = [...rangesOf(from, to), ...beatenBeside(from, to)];
    for (let at = 0; at < hidden.length; at += RANGE_PART) {
      say(["f", 0, ++time, hidden.slice(at, at + RANGE_PART)]);
    }
    const start = nextNumber;
    const born = ++time;
    for (let at = 0; at < text.length; at += TEXT_PART) {
      const part = text.slice(at, at + TEXT_PART);
      say(["i", nextNumber, at ? [me, nextNumber - 1] : left || 0, right || 0, part, born, field || 0, ...(batch && !field ? [batch] : [])]);
      nextNumber += part.length;
    }
    step ||= newStep("");
    step.parts.push({ field, old, text, left, follower, hidden, added: text ? [[me, start, text.length]] : [] });
    undone = [];
  }

  function newStep(name, place) {
    const made = { name, at: 0, parts: [], place };
    steps.push(made);
    steps.splice(0, steps.length - STEP_LIMIT);
    return made;
  }

  // The parts of the ranges that are seen now, or the ones that are not.
  function pickRanges(ranges, isSeen) {
    const seen = new Set(look().list.map(({ piece }) => piece));
    return ranges.flatMap(([writer, number, length]) => {
      const found = [];
      for (let at = number; at < number + length;) {
        const piece = pieceAt([writer, at]);
        const end = Math.min(piece.number + piece.text.length, number + length);
        if (seen.has(piece) === isSeen) {
          found.push([writer, at, end - at]);
        }
        at = end;
      }
      return found;
    });
  }

  function setSeen(ranges, isOn) {
    for (let at = 0; at < ranges.length; at += RANGE_PART) {
      say(["f", isOn ? 1 : 0, ++time, ranges.slice(at, at + RANGE_PART)]);
    }
  }

  // Takes back what one step did. What somebody else has changed since stays as it is. Returns what undoes this undoing.
  function takeBack(done) {
    const parts = [];
    for (const part of [...done.parts].reverse()) {
      if (part.field) {
        const from = placeAfter(part.left);
        const to = part.follower ? placeAfter(part.follower) - 1 : look().text.length;
        if (look().text.slice(from, Math.max(from, to)) === part.text) {
          step = { parts: [] };
          change(from, from + part.text.length, part.old, true);
          parts.push(...step.parts);
        }
        continue;
      }
      const added = pickRanges(part.added, true);
      const back = pickRanges(part.hidden, false);
      setSeen(added, false);
      setSeen(back, true);
      if (added.length || back.length) {
        parts.push({ field: "", old: "", text: "", hidden: added, added: back });
      }
    }
    step = null;
    return parts;
  }

  function travel(from, to, place) {
    step = null;
    while (from.length) {
      const last = from.pop();
      const isUndo = from === steps;
      const keptUndone = undone;
      const parts = last.parts.length ? takeBack(last) : [];
      undone = keptUndone;
      if (parts.length) {
        to.push({ name: "", at: 0, parts, place });
        return { text: look().text, place: last.place, isUndo };
      }
    }
    return null;
  }

  // The text as it was when only these changes were there: { writer: count }.
  function textAt(vector) {
    const old = createText(seedText, "");
    old.receive([...log].filter(([writer]) => writer !== SEED).flatMap(([writer, list]) =>
      list.slice(0, vector[writer] || 0).map((change, index) => [writer, index + 1, change])));
    return old.text();
  }

  if (seedText) {
    take(SEED, ["i", 0, 0, 0, seedText, 0, 0]);
  }

  return {
    me, seed: seedText, change, idAt, placeAfter, knows: has, textAt, reachedFrom,
    text: () => look().text,
    // Letters that are typed one after another make one step; `place` is where the caret stood before it.
    begin(name = "", place = null, now = Date.now()) {
      const last = steps[steps.length - 1];
      if (name && step && last === step && step.name === name && now - step.at < GROUP_MS) {
        step.at = now;
        return;
      }
      step = !last || last.parts.length ? newStep(name, place) : Object.assign(last, { name, place });
      step.at = now;
    },
    // Changes that the person here did not make: Ctrl+Z does not take them back. versions: [from, to] of the page they come from.
    silently(work, versions = null) {
      // Versions that somebody has laid in before are here already: only the rest comes from this work.
      const from = versions && reachedFrom(versions[0]);
      batch = versions && from < versions[1] ? [from, versions[1]] : null;
      const kept = { steps, undone, step };
      steps = [];
      step = null;
      work();
      batch = null;
      ({ steps, undone, step } = kept);
    },
    // The work is itself a step back: redo takes it away again.
    asUndone(work) {
      const kept = { steps, undone };
      steps = [];
      step = null;
      work();
      undone = [...kept.undone, ...steps];
      steps = kept.steps;
      step = null;
    },
    undo: place => travel(steps, undone, place),
    redo: place => travel(undone, steps, place),
    canUndo: () => steps.some(entry => entry.parts.length),
    // Changes made here since the last call: [[writer, number of the change, change]]
    takeNews: () => news.splice(0),
    // Changes of others. Returns true when the text may look different.
    receive(changes) {
      waiting.push(...changes);
      let isChanged = false;
      for (let isMoving = true; isMoving;) {
        isMoving = false;
        for (let index = 0; index < waiting.length; index++) {
          const [writer, number, change] = waiting[index];
          const known = countOf(writer);
          const isOld = number <= known;
          if (isOld || (number === known + 1 && (!isSound(change) || isReady(change)))) {
            waiting.splice(index--, 1);
            if (!isOld) {
              take(writer, change);
              isChanged = true;
              isMoving = true;
            }
          }
        }
      }
      return isChanged;
    },
    isWaiting: () => waiting.length > 0,
    // { writer: how many of its changes are here }
    known: () => Object.fromEntries([...log].filter(([writer]) => writer !== SEED).map(([writer, list]) => [writer, list.length])),
    covers: other => Object.entries(other).every(([writer, count]) => countOf(writer) >= count),
    changesSince(other, isWanted = () => true) {
      return [...log].filter(([writer]) => writer !== SEED && isWanted(writer)).flatMap(([writer, list]) =>
        list.slice(other[writer] || 0).map((change, index) => [writer, (other[writer] || 0) + index + 1, change]));
    },
    // Who typed the letters from..to that are seen now: [[writer, letters]]; the letters of the first text belong to "@".
    // since: a state vector, letters that were known then are not counted.
    writersOf(from, to, since = {}) {
      const counts = new Map();
      rangesOf(from, to).forEach(([writer, number, length]) => {
        const fresh = number + length - Math.max(number, since[writer] || 0);
        if (fresh > 0) {
          counts.set(writer, (counts.get(writer) || 0) + fresh);
        }
      });
      return [...counts];
    },
  };
}
