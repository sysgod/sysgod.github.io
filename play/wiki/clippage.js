// Saving from other places (spec WK-07 «Вырезки»): what «Поделиться» of a phone gives (#/clip?title&text&url through manifest.json), and
// what the button
// of the browser shows after it has saved. The place is remembered on this device.
import { call } from "./api.js";
import { line } from "./asks.js";
import { pick } from "./deskparts.js";
import { button, make, toast } from "./dom.js";
import { pageAddress } from "./render.js";
import { drawCrumbs } from "./side.js";
import { go, parts, problemText } from "./state.js";

const LAST = "wiki_clip_place";
// A phone often puts the address into the words.
export function readShared(params) {
  const text = params.get("text") || "";
  const url = params.get("url") || text.match(/https?:\/\/\S+/)?.[0] || "";
  return { title: params.get("title") || "", url, text: text.replace(url, "").trim() };
}

export async function openClip(isCurrent) {
  const given = readShared(new URLSearchParams(location.hash.split("?")[1] || ""));
  const answer = await call("clip_places");
  if (!isCurrent()) {
    return;
  }
  document.title = "Сохранить в вики";
  drawCrumbs("", "Сохранить в вики");
  const options = Object.fromEntries([...answer.folders.map(folder => [`folder ${folder.path}`, folder.path]),
    ...answer.bases.map(base => [`base ${JSON.stringify([base.path, base.table])}`, `Таблица «${base.table}», ${base.page}`])]);
  const last = localStorage.getItem(LAST) || "";
  const where = pick("Куда", options, Object.hasOwn(options, last) ? last : Object.keys(options)[0]);
  const title = make("input", { "aria-label": "Имя", value: given.title, required: true, maxlength: 200 });
  const url = make("input", { type: "url", "aria-label": "Адрес", value: given.url });
  const text = make("textarea", { "aria-label": "Текст", rows: 5, value: given.text });
  const tags = make("input", { "aria-label": "Метки", placeholder: "Через запятую" });
  const problem = make("p", { class: "problem", role: "alert", hidden: true });
  const save = make("button", { type: "submit", class: "primary", text: "Сохранить", data: { role: "clip-save" } });
  parts.view.replaceChildren(make("div", { class: "home connect-card" }, make("h1", { text: "Сохранить в вики" }),
    make("form", { class: "form-lines", onsubmit: async event => {
    event.preventDefault();
    save.disabled = true;
    try {
      const [kind] = where.value.split(" ", 1);
      const place = where.value.slice(kind.length + 1);
      const [path, table] = kind === "base" ? JSON.parse(place) : [];
      const made = await call("clip", { title: title.value.trim(), ...(url.value.trim() ? { url: url.value.trim() } : {}), text: text.value,
        tags: tags.value.split(",").map(word => word.trim()).filter(Boolean), ...(kind === "base" ? { path, table } : { folder: place }) });
      localStorage.setItem(LAST, where.value);
      toast("Сохранено");
      go(pageAddress(made.path));
    } catch (error) {
      problem.textContent = problemText(error);
      problem.hidden = false;
      save.disabled = false;
    }
  } }, line("Имя", title), line("Адрес", url), line("Текст", text), line("Куда", where), line("Метки", tags), problem,
    make("div", { class: "actions" }, button("Отмена", () => go("#/"), { class: "quiet" }), save))));
}
