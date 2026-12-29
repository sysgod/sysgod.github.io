// Windows of the assistant beside its panel: the library of ready wishes, how to do something on the boards with the button lit, what was
// done by the assistant here, the week of a space, what happened without me.
import { boundsOf } from "./shared/geometry.mjs";
import { isPlaceless, shortText, TYPE_LABEL } from "./shared/objects.mjs";
import { call } from "./api.mjs";
import { element, field, fullTime, openDialog, toast } from "./dom.mjs";

import { ask, oops, working } from "./helper_work.mjs";
import { MURKA_FACE } from "./murka.mjs";

const LIT_MS = 9000;
const EXAMPLES = ["Как начать голосование?", "Как показать доску гостю?", "Как сделать слайды из рамок?", "Где старая версия доски?"];
const press = (label, name, run, look = "ghost") => element("button",
  { type: "button", class: look, "data-action": name, onclick: event => run(event.currentTarget) }, label);

// Simple Markdown of an answer: headings, lists, bold. Words stay words.
const bold = text => text.split(/(\*\*[^*]+\*\*)/).map(piece => (/^\*\*[^*]+\*\*$/.test(piece)
  ? element("b", {}, piece.slice(2, -2)) : piece.replace(/`/g, "")));
export const answerNode = text => element("div", { class: "helperanswer" },
  String(text).split("\n").filter(line => line.trim()).map(line => (/^#{1,4} /.test(line)
  ? element("h4", {}, bold(line.replace(/^#+ /, ""))) : element("p", { class: /^\s*([-*•]|\d+[.)]) /.test(line) ? "is-item" : "" },
    bold(line.replace(/^\s*[-*] /, "• "))))));

// ---------------------------------------------------------------- ready wishes

export async function openWishes(screen) {
  const { prompts } = await call("ai_state", screen ? { place: `board:${screen.boardId}` } : {});
  const shown = prompts.filter(entry => screen || !entry.places);
  const list = element("div", { class: "stack" });
  const search = element("input", { type: "search", placeholder: "Найти просьбу", "aria-label": "Найти просьбу", oninput: () => draw() });
  const draw = () => {
    const words = search.value.trim().toLowerCase();
    const found = shown.filter(entry => `${entry.title} ${entry.question}`.toLowerCase().includes(words));
    list.replaceChildren(...Object.entries(Object.groupBy(found, entry => entry.group || "Другое"))
      .flatMap(([group, entries]) => [element("h3", {}, group),
      element("ul", { class: "rows" },
          entries.map(entry => element("li", {},
          element("button", { type: "button", class: "row", "data-wish": entry.title, onclick: () => {
        close();
        openHelper({ screen: "talk", question: entry.question, ...(entry.fill ? {} : { send: true }) }, screen);
      } }, element("b", {}, entry.title), element("span", { class: "muted" }, entry.question)))))]),
    ...(found.length ? [] : [element("p", { class: "muted" }, "Такой просьбы нет. Напишите свою Мурке")]));
  };
  const close = openDialog("Готовые просьбы", [search, list], { wide: true });
  draw();
}
// Set by helper_panel.mjs, so the two files do not need each other.
let openHelper = () => {};
export const useHelper = open => {
  openHelper = open;
};

// ---------------------------------------------------------------- how to do it here

const nameOf = node => (node.getAttribute("aria-label") || node.title || node.textContent || "").replace(/\s+/g, " ").trim();
const isSeen = node => !!node.offsetParent && !node.closest(".layer, .ai-panel, #toasts") && nameOf(node).length > 1
  && nameOf(node).length < 80;
const buttonsNow = () => [...document.querySelectorAll("button, a.tool, a.primary, select")].filter(isSeen);

export function light(name) {
  const wanted = name.toLowerCase();
  const node = buttonsNow().find(entry => nameOf(entry).toLowerCase() === wanted)
    || buttonsNow().find(entry => nameOf(entry).toLowerCase().startsWith(wanted));
  if (!node) {
    return false;
  }
  document.querySelectorAll(".is-lit").forEach(entry => entry.classList.remove("is-lit"));
  node.classList.add("is-lit");
  node.scrollIntoView({ block: "nearest", inline: "nearest" });
  const off = () => node.classList.remove("is-lit");
  node.addEventListener("click", off, { once: true });
  setTimeout(off, LIT_MS);
  return true;
}

export function openHow({ screen = null, person }) {
  const area = element("input", { name: "question", maxlength: 300, required: true, autocomplete: "off",
    placeholder: "Например: как включить таймер" });
  const answer = element("div", { "data-part": "how-answer", role: "status" });
  const send = async question => {
    const buttons = [...new Set(buttonsNow().map(nameOf))];
    answer.replaceChildren(element("p", { class: "muted" }, "Смотрю, что умеют доски…"));
    go.disabled = true;
    try {
      const { answer: { answer: words, button } } = await ask("help", { question, buttons }, { person });
      const isThere = buttons.includes(button);
      answer.replaceChildren(...[answerNode(words), isThere
          ? element("div", { class: "actions" }, press(`Показать кнопку «${button}»`, "how-show", () => {
        close();
        light(button) || toast("Этой кнопки сейчас не видно", { isBad: true });
      }, "primary")) : null].filter(Boolean));
    } catch (error) {
      answer.replaceChildren(element("p", { class: "problem" }, error.message));
    }
    go.disabled = false;
  };
  const go = element("button", { type: "submit", class: "primary", "data-action": "how-ask" }, "Спросить");
  const form = element("form", { class: "stack", onsubmit: event => {
    event.preventDefault();
    send(area.value.trim());
  } }, field("Что вы хотите сделать?", area), element("div", { class: "actions" }, go), answer,
  element("div", { class: "actions" }, EXAMPLES.map(question => press(question, "how-example", () => {
    area.value = question;
    send(question);
  }, "ghost small"))));
  const close = openDialog("Как это сделать", form, { wide: !!screen });
}

// ---------------------------------------------------------------- what the assistant made or changed here

export function openMade(screen) {
  const { store } = screen;
  const made = [...store.objects.values()].filter(object => object.helpedAt && !isPlaceless(object)
    && !(store.objects.get(object.frame)?.helpedAt === object.helpedAt))
    .sort((first, second) => second.helpedAt - first.helpedAt);
  const close = openDialog("Что здесь сделала Мурка", made.length
    ? element("ul", { class: "rows", "data-part": "helper-made" }, made.slice(0, 200).map(object => element("li", {},
    element("button", { type: "button", class: "row", "data-made": object.id, onclick: () => {
      close();
      screen.showObject(object);
    } }, element("b", {}, shortText(object, 80) || TYPE_LABEL[object.type]), element("span", { class: "muted" },
      `${TYPE_LABEL[object.type]} · ${fullTime(object.helpedAt)} · по просьбе: ${object.authorName || "?"}`)))))
    : element("p", { class: "muted" }, "Мурка здесь ещё ничего не делала."), { wide: true });
}

// A small sign at every thing of the assistant while the person wants to see them.
export function paintMade(screen, context) {
  if (!screen.showsMade) {
    return;
  }
  const { view, store } = screen;
  for (const object of store.objects.values()) {
    if (object.helpedAt && !isPlaceless(object) && object.type !== "connector" && object.type !== "comment") {
      const box = view.drawingOf(object).bounds || boundsOf(object);
      const [left, top] = view.toScreen(box.x, box.y);
      context.save();
      context.fillStyle = "#7048e8";
      context.beginPath();
      context.arc(left, top, 9, 0, Math.PI * 2);
      context.fill();
      context.translate(left - 6, top - 6);
      context.scale(0.5, 0.5);
      context.strokeStyle = "#ffffff";
      context.lineWidth = 2.6;
      context.stroke(new Path2D(MURKA_FACE));
      context.restore();
    }
  }
}

// ---------------------------------------------------------------- the week of a space, what happened without me

export function weekButton({ space, who }) {
  return press("Итог недели", "space-week", async node => {
    node.disabled = true;
    try {
      const person = await who();
      const { answer } = await working(null, "Мурка собирает неделю",
        options => ask("space_week", { space: space.id }, { person, ...options }));
      const area = element("textarea", { rows: 12, maxlength: 4000, "aria-label": "Итог недели" });
      area.value = answer;
      const close = openDialog(`Неделя: ${space.title}`, element("div", { class: "stack", "data-part": "space-week" }, area,
        element("p", { class: "muted" }, "Это видите только вы. Поправьте и напишите новостью, если нужно всем."),
        element("div", { class: "actions" }, press("Написать новостью", "week-news", async button => {
          button.disabled = true;
          await call("space_news_add", { space: space.id, title: "Итог недели", text: area.value }).then(() => {
            close();
            toast("Новость в пространстве");
          }).catch(oops);
          button.disabled = false;
        }, "primary"), press("Скопировать", "week-copy",
          () => navigator.clipboard.writeText(area.value).then(() => toast("Скопировано")).catch(oops)))), { wide: true });
    } catch (error) {
      oops(error);
    }
    node.disabled = false;
  });
}

export const catchButton = (screen, days) => press("Словами", "catch-words", async node => {
  node.disabled = true;
  try {
    const { answer } = await working(screen, "Мурка смотрит, что было без вас",
      options => ask("catch_up_words", { board: screen.boardId, ...(days ? { days } : {}) },
      { person: screen.store.me.person, ...options }));
    openDialog("Без вас", element("div", { "data-part": "catch-words" }, answerNode(answer)));
  } catch (error) {
    oops(error);
  }
  node.disabled = false;
});

