// Typing words of which some look different: a field of the page that behaves like a textarea (value, selectionStart, setRangeText…), so
// everything that listens to the field of an object goes on working, and knows bold, colours, links and lists besides.
import { fillText, placeIn, pointAt, readLetters } from "./doc_dom.mjs";
import { marksOf, styleOf, textOfLetters } from "./shared/doc_marks.mjs";
import { lettersOf, listLine, looksOf, markerFor, MOST_LEVELS, renumbered, WORD_MARKS, wordsOf } from "./shared/word_looks.mjs";
import { element } from "./dom.mjs";

const MOST_STEPS = 200;
const TYPED_LISTS = [[/^( *)[-*] /, "dot"], [/^( *)\[ ?\] /, "check"], [/^( *)(\d{1,3})[.)] /, "number"]];
const FLAG_KEYS = { KeyB: "bold", KeyI: "italic", KeyU: "underline" };
const plain = words => [...words].map(text => ({ text, style: "" }));

// options: { value, looks, longest, theme(), onLink(area) }
export function createRichArea({ value, looks, longest, theme, onLink }) {
  const area = element("div", { id: "editor", contenteditable: "true", role: "textbox", "aria-multiline": "true", spellcheck: "true" });
  let letters = lettersOf(value, looks);
  let steps = [];
  let undone = [];
  let nextLook = null;      // bold was pressed without a selection: the next letters get it
  let isComposing = false;
  let kept = [0, 0];        // the last selection: a menu of the bar takes the caret away

  const show = (from, until = from) => {
    fillText(area, textOfLetters(letters), { theme: theme(), isOpenTalk: () => false });
    setSelection(from, until);
  };
  const setSelection = (from, until) => {
    kept = [from, until];
    if (!area.isConnected) {
      return;
    }
    const range = document.createRange();
    range.setStart(...pointAt(area, from));
    range.setEnd(...pointAt(area, until));
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  };
  // Places are counted in letters (an emoji is one), the selection of the page is asked each time.
  const selection = () => {
    const current = getSelection();
    if (current.rangeCount && area.contains(current.anchorNode) && area.contains(current.focusNode)) {
      const range = current.getRangeAt(0);
      kept = [placeIn(area, range.startContainer, range.startOffset), placeIn(area, range.endContainer, range.endOffset)];
    }
    return kept.map(place => Math.min(place, letters.length));
  };
  const tell = () => area.dispatchEvent(new Event("input", { bubbles: true }));
  const remember = () => {
    steps = [...steps.slice(1 - MOST_STEPS), { letters, place: kept }];
    undone = [];
  };
  const put = (changed, from, until = from) => {
    remember();
    letters = changed.slice(0, longest);
    show(Math.min(from, letters.length), Math.min(until, letters.length));
    tell();
  };
  const insert = (words, style = null) => {
    const [from, until] = selection();
    const look = style ?? nextLook ?? letters[from ? from - 1 : until]?.style ?? "";
    // A link does not grow by what is typed behind it.
    const own = { ...marksOf(look), link: style === null && letters[from]?.style !== look ? "" : marksOf(look).link };
    const added = [...words].map(text => ({ text, style: text === "\n" ? "" : styleOf(own) }));
    put([...letters.slice(0, from), ...added, ...letters.slice(until)], from + added.length);
    nextLook = null;
  };

  // ---------------------------------------------------------------- looks

  const lookAt = () => {
    const [from, until] = selection();
    if (from === until) {
      return marksOf(nextLook ?? letters[from ? from - 1 : 0]?.style ?? "");
    }
    const inside = letters.slice(from, until).filter(letter => letter.text.trim()).map(letter => marksOf(letter.style));
    return Object.fromEntries(WORD_MARKS.map(name => [name, inside.length && inside.every(marks => marks[name] === inside[0][name])
      ? inside[0][name] : ""]));
  };
  const setLook = change => {
    const [from, until] = selection();
    if (from === until) {
      nextLook = styleOf({ ...lookAt(), ...change });
      return;
    }
    put(letters.map((letter, index) => (index < from || index >= until || letter.text === "\n" ? letter
      : { ...letter, style: styleOf({ ...marksOf(letter.style), ...change }) })), from, until);
  };

  // ---------------------------------------------------------------- lists

  const lineStart = place => {
    let start = place;
    while (start > 0 && letters[start - 1].text !== "\n") {
      start -= 1;
    }
    return start;
  };
  const lineEnd = place => {
    let end = place;
    while (end < letters.length && letters[end].text !== "\n") {
      end += 1;
    }
    return end;
  };
  const listAt = place => listLine(wordsOf(letters.slice(lineStart(place), lineEnd(place))));
  // Changes every line of the selection: change(found, words of the line) returns the new marker, null leaves it alone.
  const changeLines = change => {
    const [from, until] = selection();
    const [start, end] = [lineStart(from), lineEnd(until)];
    const lines = [[]];
    letters.slice(start, end).forEach(letter => (letter.text === "\n" ? lines.push([]) : lines[lines.length - 1].push(letter)));
    let moved = 0;
    const changed = lines.flatMap((line, index) => {
      const found = listLine(wordsOf(line));
      const marker = change(found, index);
      const fresh = marker === null ? line : [...plain(marker), ...line.slice(found?.length || 0)];
      moved += index ? 0 : fresh.length - line.length;
      return index ? [{ text: "\n", style: "" }, ...fresh] : fresh;
    });
    const all = renumbered([...letters.slice(0, start), ...changed, ...letters.slice(end)]);
    const grown = all.length - letters.length;
    put(all, Math.max(start, from + moved), from === until ? Math.max(start, from + moved) : until + grown);
  };
  const setList = kind => {
    const isOn = listAt(selection()[0])?.kind === kind;
    changeLines((found, index) => (isOn ? "" : markerFor(kind, found?.level || 0, index + 1)));
  };
  const shiftLevel = step => changeLines(found => {
    if (!found) {
      return null;
    }
    const level = Math.max(0, Math.min(MOST_LEVELS, found.level + step));
    return markerFor(found.kind, level).replace("☐", found.isDone ? "☑" : "☐");
  });

  const breakLine = () => {
    const [from, until] = selection();
    const found = from === until ? listAt(from) : null;
    if (!found) {
      insert("\n", "");
      return;
    }
    const [start, end] = [lineStart(from), lineEnd(from)];
    if (end - start <= found.length) {
      // An empty line of a list: Enter goes one level out, then ends the list.
      found.level ? shiftLevel(-1) : put(renumbered([...letters.slice(0, start), ...letters.slice(end)]), start);
      return;
    }
    const marker = markerFor(found.kind, found.level, 2);
    const changed = renumbered([...letters.slice(0, from), { text: "\n", style: "" }, ...plain(marker), ...letters.slice(from)]);
    put(changed, from + 1 + (listLine(wordsOf(changed.slice(from + 1, from + 40)).split("\n")[0])?.length || marker.length));
  };

  // «- », «1. » and «[] » typed at the beginning of a line begin a list. typed: the letters that came just now.
  const typedList = typed => {
    const [place] = selection();
    const start = lineStart(place);
    const words = wordsOf(letters.slice(start, place));
    const [pattern, kind] = TYPED_LISTS.find(([wanted]) => wanted.test(words)) || [];
    const [sign, spaces, number] = pattern ? pattern.exec(words) : [""];
    if (!pattern || sign.length <= words.length - typed.length || sign.endsWith(`${number}. `)) {
      return;
    }
    const marker = markerFor(kind, Math.min(MOST_LEVELS, Math.floor(spaces.length / 2)), number);
    const grown = [...marker].length - sign.length;
    put([...letters.slice(0, start), ...plain(marker), ...letters.slice(start + sign.length)], place + grown);
  };

  // ---------------------------------------------------------------- what the page tells

  const step = (from, to) => {
    const last = from.pop();
    if (last) {
      to.push({ letters, place: selection() });
      ({ letters } = last);
      show(...last.place);
      tell();
    }
  };

  area.addEventListener("compositionstart", () => {
    isComposing = true;
  });
  area.addEventListener("compositionend", () => {
    isComposing = false;
  });
  area.addEventListener("beforeinput", event => {
    const { inputType, data } = event;
    const own = {
      insertParagraph: breakLine, insertLineBreak: breakLine, historyUndo: () => step(steps, undone),
        historyRedo: () => step(undone, steps),
      formatBold: () => setLook({ bold: !lookAt().bold }), formatItalic: () => setLook({ italic: !lookAt().italic }),
      formatUnderline: () => setLook({ underline: !lookAt().underline }),
      insertFromPaste: () => {}, insertFromDrop: () => insert(event.dataTransfer?.getData("text/plain") || ""),
      insertText: nextLook === null || isComposing ? null : () => insert(data || ""),
    }[inputType];
    if (own) {
      event.preventDefault();
      own();
    } else if (inputType.startsWith("format")) {
      event.preventDefault();
    } else if (inputType.startsWith("insert") && letters.length >= longest && getSelection().isCollapsed) {
      event.preventDefault();
    }
  });
  area.addEventListener("input", event => {
    if (!event.isTrusted) {
      return;
    }
    remember();
    letters = readLetters(area);
    event.inputType === "insertText" && event.data?.includes(" ") && !isComposing && typedList(event.data);
  });
  area.addEventListener("paste", event => {
    event.preventDefault();
    const words = event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
    words && area.dispatchEvent(new CustomEvent("pastewords", { detail: words, cancelable: true })) && insert(words);
  });
  area.addEventListener("keydown", event => {
    const isCommand = (event.ctrlKey || event.metaKey) && !event.altKey;
    const flag = isCommand && !event.shiftKey && FLAG_KEYS[event.code];
    const run = flag ? () => setLook({ [flag]: !lookAt()[flag] })
      : isCommand && event.shiftKey && event.code === "KeyX" ? () => setLook({ strike: !lookAt().strike })
        : isCommand && event.code === "KeyK" ? () => onLink(area)
          : isCommand && event.code === "KeyZ" ? () => (event.shiftKey ? step(undone, steps) : step(steps, undone))
            : isCommand && event.code === "KeyY" ? () => step(undone, steps)
              : event.key === "Enter" && !isCommand && !event.isComposing ? breakLine
                : event.key === "Tab" && listAt(selection()[0]) ? () => shiftLevel(event.shiftKey ? -1 : 1) : null;
    if (run) {
      event.preventDefault();
      event.stopImmediatePropagation();
      run();
    }
  });

  // ---------------------------------------------------------------- the face of a textarea

  // An emoji is one letter here and two in a string: whoever works with `value` counts as strings do.
  const inString = place => wordsOf(letters.slice(0, place)).length;
  const inLetters = place => [...area.value.slice(0, place)].length;
  Object.defineProperties(area, {
    value: { get: () => wordsOf(letters), set: words => {
      letters = lettersOf(words);
      show(letters.length);
    } },
    selectionStart: { get: () => inString(selection()[0]) },
    selectionEnd: { get: () => inString(selection()[1]) },
  });
  return Object.assign(area, {
    select: () => setSelection(0, letters.length),
    setSelectionRange: (from, until) => setSelection(inLetters(from), inLetters(until)),
    setRangeText(words, from = area.selectionStart, until = area.selectionEnd) {
      const [start, end] = [inLetters(from), inLetters(until)];
      put([...letters.slice(0, start), ...plain(words), ...letters.slice(end)], start + [...words].length);
    },
    letters: () => letters,
    looks: () => looksOf(letters),
    lookAt, setLook, setList, listAt: () => listAt(selection()[0]), marked: selection, setSelection, begin: () => show(letters.length),
    // The words of the selection, or the link around the caret.
    linkAt() {
      const [from, until] = selection();
      const { link } = marksOf(letters[Math.min(from, letters.length - 1)]?.style || "");
      return { link: link || "", from, until };
    },
    clearLooks: () => setLook(Object.fromEntries(WORD_MARKS.map(name => [name, ""]))),
  });
}
