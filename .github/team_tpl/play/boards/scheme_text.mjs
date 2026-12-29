// The text of a scheme as a field with coloured words, numbers of rows, wrapping, a mark on the row with a mistake and on the rows of the
// chosen shapes (spec BD-03 §21). The letters are drawn under a transparent textarea, so typing, undo and the phone keyboard stay native.
import { element } from "./dom.mjs";

const LONGEST = 60000;
const WORDS = new Set(("flowchart graph subgraph end direction style classdef class click linkstyle sequencediagram participant actor "
  + "loop alt else opt"
  + " par and note over activate deactivate statediagram state classdiagram erdiagram gantt section title dateformat pie mindmap journey"
  + " timeline quadrantchart gitgraph commit branch checkout merge kanban component package database rectangle usecase interface enum "
    + "entity"
  + " start stop if then elseif endif while endwhile fork repeat resource module variable create table primary foreign key references not "
    + "null"
  + " unique").split(" "));
const TOKENS = new RegExp([/(%%.*|^\s*(?:#|--|').*|"(?:[^"\\]|\\.)*")/, /(<\|?[-.=]+[ox*]?|[ox*]?[-.=]{2,}\|?>?|[-=.]+>>?|:::?)/,
  /([\p{L}_][\p{L}\p{N}_-]*)/, /(\[[^\]\n]*\]?|\{[^}\n]*\}?|\([^)\n]*\)?|\|[^|\n]*\|)/].map(part => part.source).join("|"), "gu");
const KIND = ["", "note", "line", "word", "label"];

function paintRow(text) {
  const nodes = [];
  let last = 0;
  for (const found of text.matchAll(TOKENS)) {
    const group = found.slice(1).findIndex(Boolean) + 1;
    if (group === 3 && !WORDS.has(found[0].toLowerCase().replace(/-v2$/, ""))) {
      continue;
    }
    nodes.push(text.slice(last, found.index), element("span", { class: `script_${KIND[group]}` }, found[0]));
    last = found.index + found[0].length;
  }
  return [...nodes, text.slice(last)].filter(Boolean);
}

export class ScriptField {
  // onInput(value), onRow(index): the row the caret stands in.
  constructor({ value = "", isLocked = false, onInput = () => {}, onRow = () => {} }) {
    this.onInput = onInput;
    this.onRow = onRow;
    this.marks = { bad: -1, lit: new Set() };
    this.rows = [];
    this.area = element("textarea", { class: "scriptarea", spellcheck: "false", autocomplete: "off", autocapitalize: "off", wrap: "off",
      maxlength: LONGEST, "aria-label": "Текст схемы", "data-part": "script", readonly: isLocked, oninput: () => {
        this.draw();
        this.onInput(this.area.value);
      }, onkeydown: event => this.key(event), onkeyup: () => this.tellRow(), onpointerup: () => setTimeout(() => this.tellRow()) });
    this.look = element("div", { class: "scriptlook", "aria-hidden": "true" });
    this.node = element("div", { class: "scriptbox" }, element("div", { class: "scriptsheet" }, this.look, this.area));
    this.value = value;
  }

  get value() {
    return this.area.value;
  }

  // The caret stays at its letters when a text of somebody else comes in above it.
  set value(text) {
    if (this.area.value !== text) {
      const { selectionStart, selectionEnd, value: before } = this.area;
      const isFocused = document.activeElement === this.area;
      const tail = before.slice(selectionEnd);
      this.area.value = text;
      if (isFocused) {
        const at = text.endsWith(tail) ? text.length - tail.length : Math.min(selectionStart, text.length);
        this.area.setSelectionRange(at, at);
      }
    }
    this.draw();
  }

  wrap(isOn) {
    this.node.classList.toggle("is-wrapped", isOn);
    this.area.wrap = isOn ? "soft" : "off";
  }

  key(event) {
    event.stopPropagation();
    if (event.key === "Tab" && !event.shiftKey && !this.area.readOnly) {
      event.preventDefault();
      document.execCommand("insertText", false, "  ");
    }
  }

  tellRow() {
    this.onRow(this.area.value.slice(0, this.area.selectionStart).split("\n").length - 1);
  }

  // Only rows that have changed are painted again: a long text stays quick to type in.
  draw() {
    const rows = this.area.value.split("\n");
    rows.forEach((text, index) => {
      const known = this.rows[index];
      if (known?.text === text) {
        return;
      }
      const node = known?.node || element("div", { class: "scriptrow", "data-number": String(index + 1) });
      node.replaceChildren(...(text ? paintRow(text) : ["\u200b"]));
      if (!known) {
        this.look.append(node);
      }
      this.rows[index] = { text, node };
    });
    this.rows.splice(rows.length).forEach(({ node }) => node.remove());
    this.mark(this.marks);
  }

  mark({ bad = this.marks.bad, lit = this.marks.lit }) {
    this.marks = { bad, lit };
    this.rows.forEach(({ node }, index) => {
      node.classList.toggle("is-bad", index === bad);
      node.classList.toggle("is-lit", lit.has(index));
    });
  }

  showRow(index) {
    const row = this.rows[index]?.node;
    if (row && (row.offsetTop < this.node.scrollTop || row.offsetTop + row.offsetHeight > this.node.scrollTop + this.node.clientHeight)) {
      this.node.scrollTop = Math.max(0, row.offsetTop - this.node.clientHeight / 3);
    }
  }
}
