// Parts of «Управление» about data: how long things are kept, data held for a review, programs that watch the journal, the whole studio in
// one file. Server: core/studio_admin.mjs, core/people_care.mjs; the table pages come from export_table (core/desk.mjs).
import { html, icon, isoDate, plural, shortDate, ago, saveFile, toast } from "tracker/base";
import { api, readFile, serviceAddress } from "tracker/api";
import { ask, askSure, showOnce } from "tracker/dialogs";
import { secure } from "tracker/account";
import { find, lineOf, nameOf, showText, thenChanged } from "tracker/access_kit";
import { zip } from "tracker/slides";

const MOST_PART = 200 * 1048576;
const dayOf = time => shortDate(isoDate(new Date(time)));

// ---------------------------------------------------------------- terms

const termsPart = ({ rule, terms }) => html`<form class="panelbox" data-form="retention"><h3>Что уходит само и когда</h3><p
  class="muted">Сейчас ноль значит: никогда, само ничего не уходит. Срабатывает ночью, понемногу.
  Данные, удержанные для разбора, не трогаются никогда.</p>${terms.map(term =>
    html`<label class="fieldline"><span>${term.title}</span><input type="number" min="0" name="${term.name}"
  value="${rule[term.name]}"><small>Дней, не меньше ${term.least}</small></label>`)}<button class="primary">Показать, что
    уйдёт</button></form>`;

const lookBody = parts => (parts.length ? parts.map(part => html`<h3>${part.title}, ${part.days} дней</h3><p>Сейчас таких:
  <b>${part.count}</b>${part.held
  ? `, удержано и останется: ${part.held}` : ""}</p>${part.first.map(row =>
  html`<p class="muted">${row.id} ${row.title}</p>`)}${part.count > part.first.length
  ? html`<p class="muted">и ещё ${part.count - part.first.length}</p>` : ""}`) : html`<p>Ничего не будет уходить само.</p>`);

// ---------------------------------------------------------------- holds

function holdsPart({ holds }) {
  return html`<section class="panelbox"><h3>Удержано для разбора</h3><p class="muted">Пока данные человека удержаны, ничего из написанного
    им не удаляется: ни корзиной, ни сроком, ни им самим.
    Удержать можно в «Люди», «Управлять».</p>${holds.length ? holds.map(hold => lineOf(html`<b>${hold.name}</b>: ${hold.reason}<br><span
      class="muted">с ${dayOf(hold.created)}, решил(а)
    ${nameOf(hold.author)}${hold.released ? `, закончено ${dayOf(hold.released)}` : ""}</span>`, hold.released ? [] : [["hold-data",
      "Скачать данные", { id: hold.id }], ["hold-release",
    "Закончить", { id: hold.id }]])) : html`<p class="muted">Сейчас ничего не удержано.</p>`}</section>`;
}

// ---------------------------------------------------------------- the journal for programs

const feedsPart = ({ feeds }) => html`<section class="panelbox"><h3>Журнал для программ надзора</h3><p class="muted">Программа читает
  журнал сама по адресу и ключу. Менять она ничего не может.</p>
  <code class="keytext">${serviceAddress("/v1/journal/feed")}</code>${feeds.map(feed =>
    lineOf(html`<b>${feed.title}</b> <span class="muted">${feed
  .last_used ? `читала ${ago(feed.last_used)}` : "ещё не читала"}</span>`, [["feed-close", "Закрыть", { id: feed.id },
    "ghost danger"]]))}<button type="button" class="ghost"
  data-act="feed-make">${icon("plus", 16)} Новый ключ</button></section>`;

// ---------------------------------------------------------------- the whole studio in one file

const copyPart = () => html`<section class="panelbox"><h3>Вся студия одним архивом</h3><p class="muted">Записи, слова, история, проекты,
  цели и файлы, как они есть сейчас. Паролей, ключей и входов
  в архиве нет. Большая студия придёт несколькими архивами.</p><label class="flag"><input type="checkbox" id="copyFiles" checked> Вместе с
    файлами</label><button type="button" class="primary"
  data-act="studio-copy">Собрать архив</button><p id="copyState" role="status" class="muted">${copyWords}</p></section>`;

async function pagesOf(load, onRows) {
  const lines = [];
  for (let after = null; ;) {
    const { rows, next } = await load(after);
    lines.push(...rows.map(row => JSON.stringify(row)));
    onRows?.(rows);
    if (next === null || next === undefined) {
      return lines.length ? `${lines.join("\n")}\n` : "";
    }
    after = next;
  }
}

// A part of the archive is given away before the next one is gathered: a browser must not hold the whole studio in memory.
async function giveArchive(tables, wanted, say) {
  const day = isoDate(new Date());
  let part = 1;
  let size = 0;
  let entries = tables;
  let isLast = !wanted.length;
  const give = () => {
    saveFile(`студия ${day}${part > 1 || !isLast ? `, часть ${part}` : ""}.zip`, zip(entries), "application/zip");
    part += 1;
    entries = [];
    size = 0;
  };
  const lost = [];
  for (const [index, file] of wanted.entries()) {
    say(`Файлы: ${index + 1} из ${wanted.length}`);
    if (size + file.size > MOST_PART) {
      give();
    }
    try {
      const blob = await readFile(file.id);
      entries.push([`files/${file.id}-${String(file.name).replace(/[\\/:*?"<>|]/g, "_")}`, new Uint8Array(await blob.arrayBuffer())]);
      size += file.size;
    } catch {
      lost.push(file.name);
    }
    isLast = index === wanted.length - 1;
  }
  give();
  return { parts: part - 1, lost };
}

// The page may draw itself anew while the archive is gathered: the words are kept here and not on the page.
let copyWords = "";
async function copyStudio() {
  const isWithFiles = document.getElementById("copyFiles").checked;
  const say = words => {
    copyWords = words;
    const place = document.getElementById("copyState");
    if (place) {
      place.textContent = words;
    }
  };
  try {
    await gatherStudio(isWithFiles, say);
  } catch (error) {
    say(`Не собралось: ${error.message}`);
  }
}

async function gatherStudio(isWithFiles, say) {
  const { tables } = await api("export_table", { table: "" });
  const files = [];
  const ready = [];
  for (const table of tables) {
    say(`Собираю: ${ready.length + 1} из ${tables.length}`);
    ready.push([`${table}.jsonl`, await pagesOf(after => api("export_table", { table, ...(after === null ? {} : { after }) }), table
      === "files" ? rows => files.push(...rows) : null)]);
  }
  const { parts, lost } = await giveArchive(ready, isWithFiles ? files.filter(file => file.done) : [], say);
  say(lost.length ? `Готово, но эти файлы не прочитались: ${lost.join(", ")}` : `Готово: ${plural(parts, "архив", "архива", "архивов")}`);
}

// The data of one person, part by part: for a hold and for «Мои данные».
export async function dataArchive(operation, given) {
  const { parts } = await api(operation, given);
  const entries = [];
  for (const part of parts) {
    entries.push([`${part}.jsonl`, await pagesOf(after => api(operation, { ...given, part, ...(after === null ? {}
      : { after: String(after) }) }))]);
  }
  return zip(entries);
}

export const KEEP_PARTS = {
  terms: { title: "Сроки хранения", load: () => api("retention"), view: termsPart },
  holds: { title: "Удержано", load: () => api("holds"), view: holdsPart },
  feeds: { title: "Надзор", load: () => api("journal_feeds"), view: feedsPart },
  copy: { title: "Архив", load: async () => ({}), view: copyPart },
};

export const KEEP_ACTIONS = {
  async "hold-data"({ id }, { extra }) {
    saveFile(`данные, ${find(extra.holds, id).name}, ${isoDate(new Date())}.zip`, await dataArchive("hold_data", { id: Number(id) }),
      "application/zip");
    toast("Данные собраны в архив");
  },
  "hold-release": thenChanged(async ({ id }) => await askSure("Закончить разбор?",
    "Дальше действуют обычные правила: удалённое исчезнет, как у всех.", "Закончить")
    ? secure("hold_release", { id: Number(id) }) : false),
  "feed-make": thenChanged(async () => {
    const values = await ask({ title: "Ключ чтения журнала", button: "Создать", fields: [{ name: "title", title: "Какая программа",
      required: true }] });
    if (!values) {
      return false;
    }
    showOnce("Ключ чтения журнала", "Впиши его в программу: заголовок Authorization: Bearer <ключ>. Второй раз он не покажется.",
      (await secure("journal_feed_make", values)).key);
    return true;
  }),
  "feed-close": thenChanged(async ({ id }) => await askSure("Закрыть чтение журнала?", "Программа сразу перестанет его видеть.", "Закрыть")
    ? api("journal_feed_close", { id: Number(id) }) : false),
  "studio-copy": copyStudio,
};

export const KEEP_FORMS = {
  async retention(form) {
    const rule = Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, Number(value)]));
    const { parts, mark } = await api("retention_view", { rule });
    delete form.dataset.sent;
    if (await showText({ title: "Что уйдёт при этих сроках", body: lookBody(parts), button: "Поставить сроки",
      isDanger: parts.length > 0 })) {
      await secure("retention_set", { rule, mark });
      toast("Сроки хранения поставлены");
    }
  },
};
