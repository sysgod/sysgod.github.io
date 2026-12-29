// Words, files and history under what is not a record: a row of a table, an article, a client, a ticket. One look, one way to send.
import { changed } from "tracker/hooks";
import { ago, fullTime, html, icon, markdown, raw } from "tracker/base";
import { api, personName, state, toBase64 } from "tracker/api";
import { avatar } from "tracker/views";
import { askSure } from "tracker/dialogs";

const who = author => author.split("@")[0].split("/")[0];

export const filesBox = (files, { kind, thing, mayWrite = true }) =>
  html`<section class="panelbox"><h3>Файлы</h3>${files.map(file => html`<div class="linkline"><button type="button" class="ghost small"
    data-act="thing-file" data-id="${file.id}">${icon("clip",
      14)} ${file.name}</button><span class="muted">${Math.ceil(file.size / 1024)} КБ · ${personName(who(file.author))}</span><span class="grow"></span>
    ${mayWrite ? html`<button type="button" class="ghost small" data-act="thing-file-remove" data-id="${file.id}" aria-label="Убрать ${file.name}">✕</button>` : ""}</div>`)}
  ${mayWrite ? html`<label class="ghost tb-file">${icon("plus",
    16)} Файл<input type="file" multiple hidden data-thing-file="${kind}" data-thing="${thing}"></label>` : ""}</section>`;

export const notesBox = (notes, { kind, thing, title = "Разговор" }) =>
  html`<section class="panelbox"><h3>${title}</h3>${notes.map(note => html`<article class="comment">${avatar(who(note.author))}<div>
    <b>${personName(who(note.author))}</b> <span class="muted" title="${fullTime(note.created)}">${ago(note.created)}</span><div class="text">${markdown(note.text)}</div>
    ${who(note.author) === state.start.me.person ? html`<button type="button" class="ghost small" data-act="thing-note-remove" data-id="${note.id}">Убрать</button>` : ""}</div></article>`)}
  <form data-form="thing-note" data-id="${thing}" data-kind="${kind}" class="stack"><textarea name="text" rows="2" required aria-label="Написать"></textarea><button class="primary">Отправить</button></form></section>`;

export const historyBox = (history, words = {}) => history.length ?
  html`<details class="panelbox"><summary>История: ${history.length}</summary>${history.map(change => html`<div class="change">
  <span class="muted" title="${fullTime(change.created)}">${ago(change.created)}, ${personName(who(change.author))}</span> ${words[change.field] || change.field}: <s>${change.old || "пусто"}</s> → ${change.new || "пусто"}</div>`)}</details>` : raw("");

export async function sendThingFile(place, file, send = api) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const started = await send("thing_file_start", { ...place, name: file.name || "снимок.png", type: file.type || "application/octet-stream",
    size: bytes.length });
  for (let part = 0; part < started.parts; part++) {
    await send("thing_file_part", { id: started.id, part, data: toBase64(bytes.subarray(part * started.part_size,
      (part + 1) * started.part_size)) });
  }
  return started.id;
}

// Only pictures and plain papers open in the browser; the rest is saved, never run.
export async function takeFile(read) {
  const parts = [];
  let file;
  do {
    file = await read(parts.length);
    parts.push(Uint8Array.from(atob(file.data), sign => sign.charCodeAt(0)));
  } while (parts.length < file.parts);
  const url = URL.createObjectURL(new Blob(parts, { type: "application/octet-stream" }));
  Object.assign(document.createElement("a"), { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export const TALK_ACTIONS = {
  "thing-file": ({ id }) => takeFile(part => api("thing_file", { id, part })),
  async "thing-file-remove"({ id }) {
    if (await askSure("Убрать файл?", "Вернуть его будет нельзя.", "Убрать")) {
      await api("thing_file_remove", { id });
      changed();
    }
  },
  async "thing-note-remove"({ id }) {
    await api("thing_note_remove", { id: Number(id) });
    changed();
  },
};

export const TALK_FORMS = {
  async "thing-note"(form) {
    await api("thing_note", { kind: form.dataset.kind, thing: form.dataset.id, text: form.elements.text.value });
    changed();
  },
};

// An input of files anywhere on a page of a thing.
export async function pickedThingFile(input) {
  for (const file of input.files) {
    await sendThingFile({ kind: input.dataset.thingFile, thing: input.dataset.thing }, file);
  }
  changed();
}
