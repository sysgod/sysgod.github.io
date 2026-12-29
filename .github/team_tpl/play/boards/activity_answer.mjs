// How a person answers an activity: the same nodes in the side panel of a board and on the phone of a visitor. Everything is buttons and
// fields, so it works with a finger and with keys. The words of the question come in as text, never as markup.
import { ACTIVITY_KINDS, ANSWER_LIMITS } from "./shared/activity_rules.mjs";
import { bodyParts, statusWords } from "./shared/draw_activities.mjs";
import { partToSvg } from "./shared/svg.mjs";
import { element } from "./dom.mjs";

const SPACE = "http://www.w3.org/2000/svg";
const PICTURE = { width: 320, least: 120 };

// The state of the service as the question the drawing knows. own: the question from the board itself, it knows all steps.
export const configOf = (state, own = null) => ({ kind: state.kind, question: state.question, labels: state.labels || [],
  scaleMost: state.scale,
  isMany: state.many, options: state.options.map(option => ({ ...option, step: state.step })), steps: own?.steps || (state.step
    ? [{ key: state.step,
    text: state.step_text || "" }] : []) });

function tallOf(config, { results }) {
  const lines = config.options.length;
  const texts = Math.min(8, Math.ceil((results?.texts?.length || 0) / 2));
  return Math.max(PICTURE.least, { choice: lines * 50, scales: lines * 58, ranking: lines * 50, matrix: 300, align: 210, cloud: 220,
    open: texts * 74,
    quiz: (lines * 48 + (results?.leaders?.length || 0) * 26 + 40) / 1, estimate: config.steps.length * 34 + 160 }[config.kind]);
}

// The results as a drawing: the same lines and colours as on the board. For whoever listens the same stands there in words.
export function resultsNode(state, theme, own = null) {
  const config = configOf(state, own);
  const height = tallOf(config, state);
  const parts = bodyParts({ x: 4, y: 4, width: PICTURE.width - 8, height: height - 8 }, config, state, theme);
  const text = `<svg xmlns="${SPACE}" viewBox="0 0 ${PICTURE.width} ${height}">${parts.map(part => partToSvg(part)).join("")}</svg>`;
  const picture = document.importNode(new DOMParser().parseFromString(text, "image/svg+xml").documentElement, true);
  picture.setAttribute("class", "activitypicture");
  picture.setAttribute("role", "img");
  picture.setAttribute("aria-label", (state.lines || []).join("; ") || "Ответов пока нет");
  return picture;
}

// ---------------------------------------------------------------- one kind after another: { node, read() -> value or null, isAtOnce }

const press = (label, isOn, onclick, more = {}) => element("button", { type: "button", class: "answerbutton", "aria-pressed": String(isOn),
  onclick, ...more },
  label);

function chooseOne(state) {
  const chosen = new Set(state.mine.value || []);
  const isMany = state.many || state.kind === "quiz";
  const node = element("div", { class: "answers", role: "group", "aria-label": "Ответы" });
  const show = () => node.replaceChildren(...state.options.map(option => press(option.text, chosen.has(option.key), () => {
    const wasOn = chosen.has(option.key);
    isMany || chosen.clear();
    wasOn ? chosen.delete(option.key) : chosen.add(option.key);
    show();
    node.querySelector(`[data-option="${option.key}"]`)?.focus({ preventScroll: true });
  }, { "data-option": option.key })));
  show();
  return { node, read: () => (chosen.size ? [...chosen] : null), message: "Выберите ответ", hint: state.kind === "quiz"
    ? "Верных ответов может быть несколько" : state.many ? "Можно несколько" : "" };
}

function writeSeveral(state, { count, letters, label, more, isLong }) {
  const list = element("div", { class: "answers" });
  const add = (value = "") => {
    const input = element(isLong ? "textarea" : "input", { maxlength: letters, "aria-label": label, placeholder: label, value, ...(isLong
      ? { rows: 3 }
      : { type: "text", autocomplete: "off" }) });
    list.append(input);
    next.hidden = list.children.length >= count;
    return input;
  };
  const next = element("button", { type: "button", class: "ghost", "data-action": "answer-more", onclick: () => add().focus() }, more);
  (state.mine.value?.length ? state.mine.value : [""]).forEach(value => add(value));
  return { node: element("div", { class: "stack" }, list, next), message: "Напишите ответ", read: () => {
    const texts = [...list.children].map(input => input.value.trim()).filter(Boolean);
    return texts.length ? texts : null;
  } };
}

function markLines(state) {
  const marks = { ...state.mine.value };
  const numbers = Array.from({ length: state.scale }, (_, index) => index + 1);
  const [left, right] = state.labels;
  const rows = state.options.map(option => {
    const row = element("div", { class: "marks", role: "group", "aria-label": option.text });
    const show = () => row.replaceChildren(...numbers.map(number => press(String(number), marks[option.key] === number, () => {
      marks[option.key] = number;
      show();
    }, { "data-mark": `${option.key}:${number}` })));
    show();
    return element("div", { class: "markline" }, element("b", {}, option.text), row);
  });
  return { node: element("div", { class: "answers" }, left || right ? element("p", { class: "edges" }, element("span", {},
    `1: ${left || "меньше"}`),
    element("span", {}, `${state.scale}: ${right || "больше"}`)) : null, rows), message: "Оцените каждую строку",
  read: () => (state.options.every(({ key }) => marks[key]) ? marks : null) };
}

function putInOrder(state) {
  const texts = new Map(state.options.map(option => [option.key, option.text]));
  const order = state.mine.value?.length === texts.size ? [...state.mine.value] : [...texts.keys()];
  const node = element("ol", { class: "answers ordering" });
  const show = () => node.replaceChildren(...order.map((key, index) => {
    const move = (step, icon, label) => press(icon, false, () => {
      order.splice(index + step, 0, ...order.splice(index, 1));
      show();
      node.querySelector(`[data-move="${key}:${step}"]:not(:disabled)`)?.focus({ preventScroll: true });
    }, { "aria-label": `${label}: ${texts.get(key)}`, "data-move": `${key}:${step}`, disabled: !order[index + step] });
    return element("li", { "data-line": key }, element("span", { class: "place" }, String(index + 1)), element("span", { class: "grow" },
      texts.get(key)),
      move(-1, "↑", "Выше"), move(1, "↓", "Ниже"));
  }));
  show();
  return { node, read: () => [...order], hint: "Самое важное сверху" };
}

function putOnField(state) {
  const places = { ...state.mine.value };
  let chosen = state.options.find(({ key }) => !places[key])?.key || state.options[0].key;
  const [left = "", right = "", bottom = "", top = ""] = state.labels;
  const chips = element("div", { class: "answers chips", role: "group", "aria-label": "Что ставим" });
  const field = element("div", { class: "field22", "data-part": "field22", onpointerdown: event => {
    const box = field.getBoundingClientRect();
    put((event.clientX - box.left) / box.width, 1 - (event.clientY - box.top) / box.height);
  } });
  const put = (x, y) => {
    places[chosen] = [x, y].map(share => Math.round(Math.min(1, Math.max(0, share)) * 1000) / 1000);
    chosen = state.options.find(({ key }) => !places[key])?.key || chosen;
    show();
  };
  // The arrows move the chosen line for whoever cannot point.
  const step = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] };
  const show = () => {
    chips.replaceChildren(...state.options.map((option, index) => press(`${index + 1}. ${option.text}${places[option.key] ? " ✓" : ""}`,
      option.key === chosen, () => {
        chosen = option.key;
        show();
      }, { "data-line": option.key, onkeydown: event => {
        if (step[event.key]) {
          event.preventDefault();
          chosen = option.key;
          const [x, y] = places[option.key] || [0.5, 0.5];
          places[option.key] = [x + step[event.key][0], y + step[event.key][1]].map(share => Math.min(1, Math.max(0, share)));
          show();
          chips.children[index].focus({ preventScroll: true });
        }
      } })));
    field.replaceChildren(element("i", { class: "edge top" }, top), element("i", { class: "edge bottom" }, bottom), element("i",
      { class: "edge left" }, left),
      element("i", { class: "edge right" }, right), ...state.options.map((option, index) => (places[option.key] ? element("b",
        { class: "spot",
        style: `left:${places[option.key][0] * 100}%;top:${(1 - places[option.key][1]) * 100}%` }, String(index + 1))
          : null)).filter(Boolean));
  };
  show();
  return { node: element("div", { class: "stack" }, chips, field), message: "Поставьте на поле каждую строку",
    hint: "Выберите строку и нажмите на поле",
    read: () => (state.options.every(({ key }) => places[key]) ? places : null) };
}

function putMyself(state) {
  const [left = "Не согласен", right = "Согласен"] = state.labels;
  let isTouched = state.mine.value !== undefined;
  const range = element("input", { type: "range", min: 0, max: 100, step: 1, value: state.mine.value ?? 50,
    "aria-label": `${left} … ${right}`,
    "data-part": "align", oninput: () => {
      isTouched = true;
    }, onpointerdown: () => {
      isTouched = true;
    } });
  return { node: element("div", { class: "aligning" }, range, element("p", { class: "edges" }, element("span", {}, left), element("span",
    {}, right))),
    message: "Поставьте себя на шкалу", read: () => (isTouched ? Number(range.value) : null) };
}

const WAYS = {
  choice: chooseOne, quiz: chooseOne, scales: markLines, ranking: putInOrder, matrix: putOnField, align: putMyself,
  open: state => writeSeveral(state, { count: ANSWER_LIMITS.texts, letters: ANSWER_LIMITS.text, label: "Ваш ответ", more: "Ещё ответ",
    isLong: true }),
  cloud: state => writeSeveral(state, { count: ANSWER_LIMITS.words, letters: ANSWER_LIMITS.word, label: "Слово", more: "Ещё слово" }),
};

// A number of an estimate goes at once: it can be changed until the leader opens them all.
function pickNumber(state, send, tell) {
  const node = element("div", { class: "marks wide", role: "group", "aria-label": "Ваша оценка" });
  const show = value => node.replaceChildren(...state.options.map(option => press(option.text, option.text === value, async () => {
    try {
      await send(option.text);
      show(option.text);
      tell("");
    } catch (error) {
      tell(error.message);
    }
  }, { "data-value": option.text })));
  show(state.mine.value);
  return node;
}

// send(value) writes the answer; what went wrong is told under the button, the answer stays in the fields.
export function answerNode(state, send) {
  const problem = element("p", { class: "problem", role: "alert", hidden: true });
  const tell = words => {
    problem.textContent = words;
    problem.hidden = !words;
  };
  if (state.kind === "estimate") {
    return element("div", { class: "answering", "data-kind": state.kind }, pickNumber(state, send, tell), problem);
  }
  const { node, read, message = "", hint = "" } = WAYS[state.kind](state);
  const isAgain = state.mine.answered;
  const button = element("button", { type: "submit", class: "primary", "data-action": "answer-send" }, isAgain ? "Поменять ответ"
    : "Ответить");
  return element("form", { class: "answering", "data-kind": state.kind, onsubmit: async event => {
    event.preventDefault();
    const value = read();
    if (value === null) {
      tell(message);
      return;
    }
    button.disabled = true;
    try {
      await send(value);
      tell("");
    } catch (error) {
      tell(error.message);
    }
    button.disabled = false;
  } }, hint ? element("p", { class: "muted" }, hint) : null, node, problem, button);
}

// May this person still answer: an answer without a name and an answer of a quiz are given once.
export const mayAnswer = state => state.accepts && !(state.mine.answered && (state.nameless || state.kind === "quiz"));

export function secondsLeft(state, now) {
  return state.until && state.state === "open" ? Math.max(0, Math.ceil((state.until - now) / 1000)) : null;
}

const place = count => `${count}-е место`;

// What the person reads above the fields.
export function headNodes(state, own = null) {
  const step = ["quiz", "estimate"].includes(state.kind) && state.step_text && state.state !== "closed" ? state.step_text : "";
  const mine = state.mine.right === undefined ? "" : state.mine.right ? `Верно, +${state.mine.score}` : "Неверно";
  return [element("p", { class: "muted" }, ACTIVITY_KINDS[state.kind].label), element("h3", { class: "question" }, step || state.question),
    element("p", { class: "muted", role: "status", "data-part": "activity-status" }, statusWords(configOf(state, own), state)),
    state.nameless && state.accepts ? element("p", { class: "muted" },
      "Без имён: никто не увидит, чей это ответ, и поменять его потом нельзя") : null,
    mine ? element("p", { class: state.mine.right ? "verdict good" : "verdict bad", "data-part": "verdict" }, mine) : null,
    state.mine.total !== undefined ? element("p", {}, `Ваши очки: ${state.mine.total}, ${place(state.mine.place)}`) : null,
    state.mine.answered && state.accepts && !mayAnswer(state) ? element("p", { "data-part": "answer-taken" }, "Ответ принят")
      : null].filter(Boolean);
}
