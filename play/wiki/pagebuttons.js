// Buttons that stand in the text of a page: their window, their look, what a press does on the screen (spec WK-03 «Кнопки»).
import { call } from "./api.js";
import { formDialog, line } from "./asks.js";
import { confirmDialog, iconButton, make, toast } from "./dom.js";
import { parseRule } from "./actions.js";
import { widgetBody } from "./markdown.js";
import { problemText, state } from "./state.js";
import { COLOURS } from "./table.js";
import { COLOUR_WORDS } from "./tablecells.js";
import { hooksDialog } from "./tablerules.js";
import { actionList, flat, pick, readPlace } from "./tablesteps.js";

const PIECES = 36;
const FALL_MS = 1600;
const EMOJI = /^(\p{Extended_Pictographic}\uFE0F?)\s*(.*)$/u;
export const bodyOfButton = value => widgetBody(`\`\`\`x\n${value}\n\`\`\``);
export const stepsOf = value => bodyOfButton(value).plain.filter(text => /^(do|let)\s/i.test(text)).join(" ");

export function throwConfetti() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    toast("Готово 🎉");
    return;
  }
  const box = make("div", { class: "confetti", "aria-hidden": "true" }, Array.from({ length: PIECES }, (_, index) => {
    const piece = make("i", { class: `back-${COLOURS[index % COLOURS.length]}` });
    piece.style.left = `${(index * 37) % 100}%`;
    piece.style.animationDelay = `${(index * 53) % 400}ms`;
    return piece;
  }));
  document.body.append(box);
  setTimeout(() => box.remove(), FALL_MS + 500);
}

// "do ask" stands before everything else: nothing happens until the person agrees.
export async function mayGoOn(text) {
  const question = parseRule(`when any ${text}`).actions.find(action => action.kind === "ask");
  return !question || confirmDialog(question.text, "", "Да, сделать");
}

// What the service left for the screen after a press. open(words) and insert(place, text) belong to the page.
export async function showSteps(answer, { open, insert }) {
  for (const step of answer.steps || []) {
    if (step.kind === "open") {
      open(step.text);
    } else if (step.kind === "insert") {
      const { where, text } = readPlace(step.text);
      insert(where, text.replace(/\\n/g, "\n"));
    }
  }
  if (answer.confetti || answer.steps?.some(step => step.kind === "confetti")) {
    throwConfetti();
  }
  if (answer.problems?.length) {
    toast(answer.problems.join(". "));
  } else if (answer.tickets?.length) {
    const [code] = answer.tickets;
    toast(`Заведена запись ${code}`, { label: "Открыть", run: () => window.open(`${state.config.tracker || "../tracker/"}#/item/${code}`,
      "_blank", "noopener") });
  } else if (!answer.steps?.length && !answer.confetti) {
    toast("Сделано");
  }
}

// onSave gets the lines of the block. value: the block as it stands, "" for a new one.
export function buttonDialog({ path, value = "", tables, tablesOf, pickPage, onSave }) {
  const { pairs } = bodyOfButton(value);
  const known = (pairs.label || "").match(EMOJI);
  const name = make("input", { "aria-label": "Название", value: known ? known[2] : pairs.label || "Новая кнопка", required: true,
    maxlength: 60 });
  const mark = make("input", { "aria-label": "Значок", value: known?.[1] || "", placeholder: "🚀", maxlength: 4, class: "small-number" });
  const colour = pick("Цвет", [["", "Обычный"], ...COLOURS.map(entry => [entry, COLOUR_WORDS[entry]])], pairs.color || "");
  const steps = actionList({ table: null, tables, tablesOf, pickPage, path, call, isButton: true, hooks: done => hooksDialog({ path, call },
    done) }, stepsOf(value));
  formDialog("Кнопка", [make("div", { class: "date-pair" }, line("Значок", mark), line("Название", name)), line("Цвет", colour),
    make("strong", { text: "Что сделать по нажатию" }),
    steps.element], "Готово", () => {
    if (!steps.hasActions()) {
      throw new Error("Заполните хотя бы одно действие");
    }
    const text = steps.read();
    parseRule(`when any ${text}`);
    onSave([`label: ${[mark.value.trim(), flat(name.value)].filter(Boolean).join(" ") || "Кнопка"}`, colour.value ? `color: ${colour.value}`
      : "",
      ...text.split(/\s+(?=(?:do|let)\s)/i)].filter(Boolean));
  });
}

// The block of a button is drawn by widgets.js with its name only; the colour is put on here each time it is drawn.
// edit(element) opens its window: a double click is not found by everybody and a phone has none.
export function dressButtons(root, { valueOf, canEdit, edit }) {
  const dress = () => root.querySelectorAll("[data-role=page-button]:not([data-colour])").forEach(press => {
    const { pairs } = bodyOfButton(valueOf(press) || "");
    press.dataset.colour = COLOURS.includes(pairs.color) ? pairs.color : "none";
    press.classList.toggle(`back-${pairs.color}`, COLOURS.includes(pairs.color));
    if (canEdit()) {
      press.after(iconButton("settings", "Настроить кнопку", () => edit(press), { class: "button-settings" }));
    }
  });
  const watch = new MutationObserver(dress);
  watch.observe(root, { childList: true, subtree: true });
  dress();
  return () => watch.disconnect();
}

export const pressProblem = error => toast(problemText(error));
