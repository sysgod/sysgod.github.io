// What the assistant does with words of the page right where they stand: better, shorter, another tone, a translation, a diagram (SK-02,
// block B10).
// The new text is shown first; the person takes it instead of the old words, puts it below, asks again or throws it away.
import { askHelper } from "./askhelper.js";
import { call } from "./api.js";
import { button, make, openMenu, toast } from "./dom.js";
import { cutRuns, readCaret, textOfRuns } from "./inline.js";
import { drawReader } from "./readonly.js";
import { pageAddress } from "./render.js";
import { actions, go, problemText, state } from "./state.js";

const LANGUAGES = ["английский", "русский", "немецкий", "португальский", "испанский", "французский", "итальянский", "польский", "турецкий",
  "украинский", "японский", "корейский", "китайский"];
const ONLY = "Верни только готовый текст, без пояснений.";
const PIECE_LETTERS = 9000;
const NO_FENCE = "Верни только блок, начиная с ```.";
export const WISHES = [
  { group: "Поправить", label: "Исправить ошибки", icon: "check", wish: `Исправь ошибки и опечатки, смысл и вид не меняй. ${ONLY}` },
  { label: "Короче", icon: "text", wish: `Сделай короче, оставь главное. ${ONLY}` },
  { label: "Подробнее", icon: "text", wish: `Раскрой подробнее, фактов не придумывай. ${ONLY}` },
  { label: "Проще", icon: "text", wish: `Перепиши простыми словами. ${ONLY}` },
  { label: "Деловой тон", icon: "text", wish: `Перепиши деловым тоном. ${ONLY}` },
  { label: "Дружеский тон", icon: "text", wish: `Перепиши тепло, по-дружески. ${ONLY}` },
  { label: "Продолжить", icon: "down", wish: `Напиши продолжение этого текста, сам текст не повторяй. ${ONLY}`, isBelow: true },
  { group: "Понять", label: "Коротко", icon: "list", wish: `Напиши краткое содержание в двух-трёх фразах. ${ONLY}`, isBelow: true },
  { label: "Главное списком", icon: "list", wish: `Выпиши главное списком. ${ONLY}`, isBelow: true },
  { label: "Дела из текста", icon: "check",
    wish: `Выпиши дела списком задач «- [ ] …»: что, кто, к какому сроку, если это сказано. ${ONLY}`, isBelow: true },
  { label: "Объяснить", icon: "bulb", wish: `Объясни это простыми словами тому, кто не в теме. ${ONLY}`, isBelow: true },
  { group: "Превратить", label: "Перевести", icon: "globe", isTranslation: true },
  { label: "Схема", icon: "flow", wish: `Сделай из этого текста схему: блок \`\`\`mermaid. ${NO_FENCE}`, isBelow: true },
  { label: "Таблица", icon: "table", wish: `Сделай из этого текста простую таблицу Markdown. ${ONLY}`, isBelow: true },
  { label: "Своя просьба", icon: "edit", isOwn: true },
];

const editorOf = () => state.screen?.editor;

// The chosen letters of one line, or whole chosen blocks, or the block with the caret.
function readPart(row = null) {
  const editor = editorOf();
  const blocks = state.screen.selection.selected();
  if (!row && blocks.length) {
    return { editor, rows: blocks, text: editor.markdownOf(blocks) };
  }
  const active = row || editor.activeRow();
  const caret = !row && active?.words ? readCaret(active.words) : null;
  if (caret && caret.end > caret.start) {
    return { editor, rows: [active], caret, text: textOfRuns(cutRuns(editor.runsOf(active), caret.start, caret.end)) };
  }
  const group = active ? editor.groupOf(active) : [];
  return active ? { editor, rows: group, text: editor.markdownOf(group) } : null;
}

let shown = null;
const close = () => {
  shown?.remove();
  shown = null;
};

function openBox(part, entry, wish) {
  close();
  const { editor, rows, caret, text } = part;
  const last = rows.at(-1);
  const wait = make("div", {});
  const result = make("div", { class: "helper-result", hidden: true, data: { role: "words-result" } });
  const foot = make("div", { class: "actions" });
  const field = make("textarea", { rows: "2", hidden: !entry.isOwn, "aria-label": "Что сделать с этим текстом",
    placeholder: "Например: перепиши как письмо игрокам" });
  let answer = "";

  const isAlive = () => rows.every(row => editor.allRows().includes(row));
  const act = work => () => {
    if (!isAlive()) {
      toast("Этот текст уже поменяли. Скопируйте ответ и вставьте сами");
      return;
    }
    close();
    work();
  };
  const putBelow = act(() => {
    editor.remember();
    editor.addMarkdown(last, answer);
    editor.changed();
  });
  const putInstead = act(() => {
    if (caret && !answer.trim().includes("\n")) {
      editor.replaceRange(rows[0], caret.start, caret.end, answer.trim());
      return;
    }
    editor.remember();
    editor.addMarkdown(last, answer);
    editor.removeRows(rows);
    editor.changed();
  });

  async function ask() {
    const asked = entry.isOwn ? field.value.trim() : wish;
    if (!asked) {
      field.focus();
      return;
    }
    foot.replaceChildren();
    result.hidden = true;
    try {
      ({ answer } = await askHelper("page_write",
        { path: state.page.path, wish: `${asked}\n\nТекст, с которым работать:\n${text}`,
        after: editor.lineOf(last),
        ...(answer ? { earlier_text: answer } : {}) }, wait));
      if (!shown) {
        return;
      }
      result.replaceChildren(drawReader(answer, state.page.path).root);
      result.hidden = false;
      const instead = button("Заменить", putInstead, { class: entry.isBelow ? "quiet" : "primary", data: { role: "words-replace" } });
      const below = button("Вставить ниже", putBelow, { class: entry.isBelow ? "primary" : "quiet", data: { role: "words-below" } });
      foot.replaceChildren(button("Отбросить", close, { class: "quiet", data: { role: "words-drop" } }),
        button("Ещё раз", ask, { class: "quiet", data: { role: "words-again" } }),
          ...(entry.isBelow ? [instead, below] : [below, instead]));
    } catch (error) {
      toast(problemText(error));
      drawStart();
    }
  }
  const drawStart = () => foot.replaceChildren(button("Отмена", close, { class: "quiet" }), button("Спросить",
    ask, { class: "primary", data: { role: "words-ask" } }));
  shown = make("div", { class: "helper-line", role: "dialog", "aria-label": `Мурка: ${entry.label}` }, make("b", { text: entry.label }),
    field, wait, result, foot);
  shown.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Enter" && !event.shiftKey && event.target === field) {
      event.preventDefault();
      ask();
    }
  });
  last.element.append(shown);
  if (entry.isOwn) {
    drawStart();
    field.focus();
  } else {
    ask();
  }
}

const languages = (anchor, run) => openMenu(anchor, LANGUAGES.map(language => ({ label: language, run: () => run(language) })),
  { label: "На какой язык", find: "Язык" });

// The menu of the assistant over chosen words, of a chosen block, of a phone.
export function openWords(anchor, row = null) {
  const part = readPart(row);
  if (!part?.text.trim()) {
    toast("Сначала выделите текст");
    return;
  }
  const start = entry => () => (entry.isTranslation
    ? languages(anchor, language => openBox(part, entry, `Переведи на ${language}, вид текста и ссылки сохрани. ${ONLY}`))
      : openBox(part, entry, entry.wish));
  openMenu(anchor, [...WISHES.flatMap(entry => [entry.group ? { words: entry.group } : null, { label: entry.label, icon: entry.icon,
    run: start(entry) }]), { label: "Умения…", icon: "star", role: "words-skills", run: () => openSkills(anchor, part.text) }],
    { label: "Мурка" });
}

// A skill of one's own or of the studio runs on the chosen words in the panel.
async function openSkills(anchor, text) {
  try {
    const { skills } = await call("ai_skills", {});
    const { openAssistant } = await import("./ai_wiki.js");
    const place = { kind: "page", id: state.page.path, title: state.page.title, picked: text };
    openMenu(anchor, skills.length ? skills.slice(0, 30).map(skill => ({ label: skill.name, note: skill.shared ? "общее" : "",
      run: () => openAssistant({ screen: "talk", skill, send: true, place }) })) : [{ words: "Умений пока нет" }], { label: "Умения" });
  } catch (error) {
    toast(problemText(error));
  }
}

// ---------------- a whole page ----------------
// A long page goes by pieces, cut at its headings: what does not fit in one answer would be lost without a word.
export function piecesOf(text, most = PIECE_LETTERS) {
  const pieces = [];
  for (const part of text.split(/(?=^#{1,3} )/m)) {
    if (pieces.length && pieces.at(-1).length + part.length <= most) {
      pieces[pieces.length - 1] += part;
    } else {
      pieces.push(part);
    }
  }
  return pieces.filter(piece => piece.trim());
}

export function translatePage(page) {
  const anchor = document.querySelector("[data-role=assistant]");
  languages(anchor, async language => {
    const strip = make("div", { class: "toast helper-page", role: "status" });
    document.body.append(strip);
    try {
      await state.screen.save();
      const { rev } = await call("outline", { path: page.path });
      const pieces = piecesOf(state.screen.text());
      const done = [];
      for (const piece of pieces) {
        const { answer } = await askHelper("page_write", { path: page.path,
          wish: `Переведи на ${language} этот кусок страницы, сохрани Markdown, ссылки, имена файлов и код как есть. ${ONLY}\n\n${piece}`,
            after: 0 }, strip);
        done.push(answer.trim());
      }
      const whole = `${done.join("\n\n")}\n`;
      const put = make("div", { class: "actions" }, button("Копией", async () => {
        strip.remove();
        const made = await call("create", { path: page.path.replace(/\.md$/i, ` (${language}).md`), text: whole, from: page.path });
        actions.loadSide();
        go(pageAddress(made.path));
      }, { class: "primary", data: { role: "translate-copy" } }), page.can_edit ? button("Вместо текста", async () => {
        strip.remove();
        await call("write", { path: page.path, base: rev, text: whole });
        actions.openRoute();
        toast("Перевод на странице. Старый текст цел в истории");
      }, { class: "quiet", data: { role: "translate-here" } }) : null, button("Отбросить", () => strip.remove(), { class: "quiet" }));
      strip.replaceChildren(make("span", { text: `Перевод готов: ${language}` }), put);
    } catch (error) {
      strip.remove();
      toast(problemText(error));
    }
  });
}

// ---------------- dictation ----------------
const LOOK_MS = 1500;
const LONGEST_LOOKS = 200;
let speaking = null;

export async function dictate() {
  if (speaking) {
    speaking.stop();
    return;
  }
  const editor = editorOf();
  const row = editor?.activeRow() || editor?.shownRows().at(-1);
  if (!row) {
    return;
  }
  const words = make("span", { text: "Говорите" });
  const strip = make("div", { class: "toast helper-page", role: "status", data: { role: "dictation" } },
    words, button("Готово", () => speaking?.stop(), { class: "primary", data: { role: "dictate-stop" } }));
  const clear = () => {
    speaking = null;
    strip.remove();
  };
  document.body.append(strip);
  try {
    const { record } = await import("./ai_voice.mjs");
    const { id } = await call("ai_sound_start", { kind: "voice" });
    const recording = await record({ call, id, onProblem: error => toast(error.message),
      onLevel: (_, seconds) => (words.textContent = `Говорите, ${Math.round(seconds)} с`) });
    speaking = { stop: async () => {
      strip.replaceChildren(make("span", { text: "Записываю слова" }));
      try {
        await recording.stop();
        await call("ai_sound_stop", { id });
        for (let count = 0; count < LONGEST_LOOKS; count++) {
          const { sound } = await call("ai_sound", { id });
          if (sound.state === "done") {
            const text = sound.lines.map(line => line.text).join(" ").trim();
            editor.allRows().includes(row) && text && (editor.remember(), editor.addMarkdown(row, text), editor.changed());
            text || toast("Слов не слышно");
            await call("ai_sound_remove", { id, what: "all" }).catch(() => {});
            break;
          }
          if (sound.state === "failed") {
            throw new Error(sound.problem || "Не вышло разобрать слова");
          }
          await new Promise(resolve => setTimeout(resolve, LOOK_MS));
        }
      } catch (error) {
        toast(problemText(error));
      }
      clear();
    } };
  } catch (error) {
    clear();
    toast(problemText(error));
  }
}
