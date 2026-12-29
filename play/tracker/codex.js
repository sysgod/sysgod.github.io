// Pictures by Codex: the queue and the brief on a card.
import { html } from "tracker/base";
import { attempt, canEdit, isClosed } from "tracker/api";
import { block, empty } from "tracker/views";
import { option } from "tracker/dialogs";
import { act, change } from "tracker/card";

const CODEX_LABEL = { queued: "ждёт очереди", drawing: "рисует сейчас", ready: "нарисовано, проверь", failed: "не вышло, смотри комментарий",
  stopped: "три попытки не вышли" };

export function codexView(items) {
  if (!items.length) {
    return empty("Графики в очереди нет", "Открой задачу, выбери вид «графика», заполни бриф и нажми «Отправить в Codex».");
  }
  const groups = ["ready", "failed", "stopped", "drawing", "queued"].map(key => [key, items.filter(item => item.custom.codex === key && !isClosed(item.status))]);
  return html`<div class="list">${groups.map(([key, group]) => block(CODEX_LABEL[key], group))}
    ${block("Принято", items.filter(item => isClosed(item.status)))}</div>`;
}

export function brief(item) {
  if (item.subtype !== "art") {
    return "";
  }
  const value = item.brief || {};
  const files = (value.files || []).map(file => `${file.name} ${file.width}x${file.height}`).join("\n");
  const references = (value.references || []).map(reference => `${reference.path || reference.file} : ${reference.role}`).join("\n");
  return html`<section><h3>Бриф для Codex</h3><form data-cardform="brief" class="stack">
    <label class="fieldline"><span>Что нарисовать</span><textarea name="what" rows="2" required>${value.what || ""}</textarea></label>
    <label class="fieldline"><span>На каком экране и где стоит</span><input name="screen" value="${value.screen || ""}" required></label>
    <label class="fieldline"><span>Файлы и размеры, по одному на строке</span><textarea name="files" rows="2" required placeholder="crystal.png 512x512">${files}</textarea></label>
    <label class="fieldline"><span>Референсы: файл и что из него взять</span><textarea name="references" rows="2" required
      placeholder="Prototipes/RailEmpire/img/shop.png : стиль и цвета">${references}</textarea></label>
    <label class="fieldline"><span>Чего не менять</span><input name="keep" value="${value.keep || ""}" required></label>
    <label class="fieldline"><span>Фон</span><select name="transparent">${[option("true", "прозрачный", value.transparent), option("false", "с фоном", value.transparent)]}</select></label>
    ${canEdit() ? html`<button class="ghost">Сохранить бриф</button>` : ""}</form></section>`;
}

function parseBrief(form) {
  const text = name => form.elements[name].value.trim();
  const lines = name => text(name).split("\n").map(entry => entry.trim()).filter(Boolean);
  return {
    what: text("what"), screen: text("screen"), keep: text("keep"), transparent: text("transparent") === "true",
    files: lines("files").map(entry => {
      const match = entry.match(/^(\S+)\s+(\d+)\s*[xх×]\s*(\d+)$/i);
      if (!match) {
        throw new Error(`Не понял файл «${entry}». Пример: crystal.png 512x512`);
      }
      return { name: match[1], width: Number(match[2]), height: Number(match[3]) };
    }),
    references: lines("references").map(entry => {
      const at = entry.search(/\s:\s/);
      if (at < 0) {
        throw new Error(`У референса «${entry}» нет роли. Пример: img/shop.png : стиль и цвета`);
      }
      return { path: entry.slice(0, at).trim(), role: entry.slice(at + 3).trim() };
    }),
  };
}

export const CODEX_CARD_ACTIONS = {
  codex: () => act("codex_send", {}, "Задача стоит в очереди Codex"),
};

export const CODEX_CARD_FORMS = {
  brief: form => attempt(async () => change({ brief: parseBrief(form) })),
};
