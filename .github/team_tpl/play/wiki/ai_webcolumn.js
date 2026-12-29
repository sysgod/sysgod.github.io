// A column filled from the internet (SK-02, rule 4): the person sees every search exactly as it goes out, takes away what must not go, and
// presses once. Each
// row is a search of its own; nothing else of the table leaves the studio. The page must stay open meanwhile.
import { call } from "./api.js";
import { button, make, openDialog, toast } from "./dom.js";
import { problemText } from "./state.js";

const MOST_ROWS = 20;
const LOOK_MS = 1200;
const LONGEST_LOOKS = 300;

async function answerOf(id) {
  for (let count = 0; count < LONGEST_LOOKS; count++) {
    const { turn } = await call("ai_turn", { id });
    if (turn.status === "done") {
      return turn;
    }
    if (["failed", "stopped"].includes(turn.status)) {
      throw new Error(turn.problem || "Вопрос снят");
    }
    await new Promise(resolve => setTimeout(resolve, LOOK_MS));
  }
  throw new Error("Мурка сейчас не отвечает: компьютер студии выключен или занят");
}

// rows: [{ number, title, cells }], put(row, value) writes one cell.
export function webColumnDialog({ column, rows, columns, put }) {
  const chosen = rows.slice(0, MOST_ROWS);
  const [first] = columns;
  const pattern = make("input", { value: `{${first}} ${column.name.toLowerCase()}`, "aria-label": "Что искать" });
  const list = make("div", { class: "web-queries" });
  const words = make("p", { class: "soft", role: "status" });
  const fields = new Map();
  const queryOf = row => pattern.value.replace(/\{([^}]+)\}/g, (_, name) => row.cells[name] ?? "").replace(/\s+/g, " ").trim().slice(0,
    200);
  const draw = () => {
    fields.clear();
    list.replaceChildren(...chosen.map(row => {
      const field = make("input", { value: queryOf(row), "aria-label": `Поиск для «${row.title}»`, maxlength: 200 });
      fields.set(row, field);
      return make("div", { class: "web-query", data: { row: row.number } }, field);
    }));
  };
  pattern.addEventListener("input", draw);
  let isStopped = false;
  const start = button(`Искать: ${chosen.length}`, async () => {
    start.disabled = true;
    pattern.disabled = true;
    let done = 0;
    for (const [row, field] of fields) {
      if (isStopped || !field.value.trim()) {
        continue;
      }
      words.textContent = `Ищу: ${++done} из ${fields.size}`;
      try {
        const found = await call("ai_web", { query: field.value });
        const web = await answerOf(found.id);
        let value = web.answer.links[0]?.link || "";
        if (column.type !== "link") {
          const { id } = await call("ai_say", { talk: found.talk, scope: "here", model: "quick",
            question: `Что записать в колонку «${column.name}» для «${row
              .title}»? Только само значение, без слов вокруг. Не нашлось: пустой ответ.` });
          value = (await answerOf(id)).answer.answer.replace(/\s*\[\d+\]/g, "").trim();
        }
        value && await put(row, value);
        field.closest(".web-query").append(make("small", { text: value ? `нашлось: ${value.slice(0, 80)}` : "не нашлось" }));
      } catch (error) {
        words.textContent = problemText(error);
        start.disabled = false;
        return;
      }
    }
    opened.close();
    toast(`Из интернета заполнено: ${done}. Проверьте, это слова чужих сайтов`);
  }, { class: "primary", data: { role: "web-run" } });
  const opened = openDialog(`Из интернета: ${column.name}`, make("div", { class: "dialog-body" },
    make("p", { text: "В интернет уйдут ровно эти слова и ничего больше. Их можно поправить, пустая строка не ищется." }), pattern, list,
      words,
    make("div", { class: "actions" }, start)), { onclose: () => (isStopped = true) });
  draw();
}
