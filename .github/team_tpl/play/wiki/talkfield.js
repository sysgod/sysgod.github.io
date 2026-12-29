// The field of a comment (spec WK-06): names after @, bold, italic, code, a link, pictures and files. One field stays the same element for
// as long as its page is open: whatever news comes, the words, the caret and the focus are where the person left them.
import { iconButton, make, toast } from "./dom.js";
import { chooseFiles } from "./asks.js";
import { inlineTokens } from "./markdown.js";
import { renderTokens } from "./render.js";
import { problemText, state } from "./state.js";
import { saveBlob } from "./transfer.js";

const MOST_NAMES = 5;
const MARKS = [["bold", "Жирный", "**"], ["italic", "Курсив", "*"], ["code", "Код", "`"]];

// Names of the studio under the field, once an @ is typed.
export function nameHelp(field) {
  const list = make("div", { class: "name-help", hidden: true });
  field.addEventListener("input", () => {
    const typed = field.value.slice(0, field.selectionStart).match(/(?:^|\s)@([\p{L} ]{0,20})$/u);
    const people = [...state.people, ...(state.groups || [])];
    const found = typed ? people.filter(person => person.name.toLowerCase().startsWith(typed[1].toLowerCase())).slice(0, MOST_NAMES) : [];
    list.hidden = !found.length;
    list.replaceChildren(...found.map(person => make("button",
      { type: "button", text: person.name, onpointerdown: event => event.preventDefault(), onclick: () => {
      const at = field.selectionStart;
      const name = /\s/.test(person.name) ? `[${person.name}]` : person.name;
      field.setRangeText(`${name} `, at - typed[1].length, at, "end");
      list.hidden = true;
      field.dispatchEvent(new Event("input"));
      field.focus();
    } })));
  });
  return list;
}

function wrap(field, sign) {
  const { selectionStart: start, selectionEnd: end, value } = field;
  field.setRangeText(`${sign}${value.slice(start, end)}${sign}`, start, end, "end");
  field.setSelectionRange(start + sign.length, end + sign.length);
  field.dispatchEvent(new Event("input"));
  field.focus();
}

function addLink(field) {
  const { selectionStart: start, selectionEnd: end, value } = field;
  const words = value.slice(start, end) || "ссылка";
  field.setRangeText(`[${words}](https://)`, start, end, "end");
  const at = start + words.length + 3;
  field.setSelectionRange(at, at + "https://".length);
  field.dispatchEvent(new Event("input"));
  field.focus();
}

// upload(file) -> { markdown } or null when this person may not add files to the page.
export function talkTools(field, upload) {
  const attach = async files => {
    for (const file of files) {
      try {
        const saved = await upload(file);
        // At the end, never at the caret: it may stand between two marks of bold words.
        const sign = saved.isImage ? "!" : "";
        const gap = field.value && !/\s$/.test(field.value) ? " " : "";
        field.setRangeText(`${gap}${sign}[${file.name}](${saved.target}) `, field.value.length, field.value.length, "end");
        field.dispatchEvent(new Event("input"));
      } catch (error) {
        toast(error.status === undefined ? error.message : problemText(error));
      }
    }
    field.focus();
  };
  if (upload) {
    field.addEventListener("paste", event => {
      const files = [...event.clipboardData.files];
      if (files.length) {
        event.preventDefault();
        attach(files);
      }
    });
  }
  field.addEventListener("keydown", event => {
    const sign = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && { KeyB: "**", KeyI: "*", KeyE: "`" }[event.code];
    if (sign) {
      event.preventDefault();
      event.stopPropagation();
      wrap(field, sign);
    } else if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      field.form?.requestSubmit();
    }
  });
  const keep = event => event.preventDefault();
  return make("div", { class: "talk-tools", role: "toolbar", "aria-label": "Оформление комментария" },
    MARKS.map(([sign, label, mark]) => iconButton(sign, label, () => wrap(field, mark), { onpointerdown: keep, data: { mark: sign } })),
    iconButton("link", "Ссылка", () => addLink(field), { onpointerdown: keep, data: { role: "talk-link" } }),
    upload ? iconButton("file", "Картинка или файл", () => chooseFiles("", true, attach), { data: { role: "talk-file" } }) : null);
}

// onSend(text) -> true when it has gone. The words stay in the field until then.
export function makeTalkForm({ isMain = false, label, hint, action = "Отправить", rows = 1, upload, onSend, onEmpty }) {
  const field = make("textarea", { rows, placeholder: hint, "aria-label": label });
  const submit = make("button", { type: "submit", class: isMain ? "primary" : "quiet small", text: action });
  const form = make("form", { class: "comment-form", onsubmit: async event => {
    event.preventDefault();
    const text = field.value.trim();
    if (!text) {
      onEmpty?.();
      return;
    }
    submit.disabled = true;
    const isSent = await onSend(text);
    submit.disabled = false;
    if (isSent && field.value.trim() === text) {
      field.value = "";
      field.dispatchEvent(new Event("input"));
    }
  } }, make("div", { class: "talk-box" }, field, nameHelp(field), talkTools(field, upload)), submit);
  const fit = () => {
    field.style.height = "auto";
    field.style.height = `${Math.min(field.scrollHeight + 2, 240)}px`;
  };
  field.addEventListener("input", fit);
  return { form, field };
}

// The words of a comment: marks, names, pictures, files.
export function drawTalkWords(text, { path, images, links }) {
  const people = new Map([...state.people, ...(state.groups || [])].map(person => [person.name.toLowerCase(), person.name]));
  const box = make("div", { class: "talk-words", onclick: event => {
    const link = event.target.closest("[data-file]");
    if (link) {
      event.preventDefault();
      saveBlob(link.dataset.file, link.textContent.trim()).catch(error => toast(problemText(error)));
    }
  } });
  box.append(...text.split("\n")
    .map(row =>
      make("p", {}, renderTokens(inlineTokens(row), { path, links: links || {}, images: images || {}, people, me: state.me.name }))));
  return box;
}
