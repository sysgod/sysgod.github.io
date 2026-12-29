// What the pages of development share: buttons, days, whose queue is open, choices of a window.
import { html, plural, shortDate } from "tracker/base";
import { state } from "tracker/api";
import { act } from "tracker/card";

export const press = (name, words, data = {}, look = "ghost") =>
  html`<button type="button" class="${look}" data-act="${name}" ${Object.entries(data).map(([key, value]) =>
  html` data-${key}="${value}"`)}>${words}</button>`;
// shortDate ends with its own dot, a sentence does not need the second one.
export const day = text => (text ? shortDate(text) : "");
export const records = total => plural(total, "запись", "записи", "записей");
export const TINTS = [["", "обычная"], ["gray", "серая"], ["red", "красная"], ["orange", "оранжевая"], ["yellow", "жёлтая"],
  ["green", "зелёная"], ["teal", "бирюзовая"], ["blue", "синяя"],
  ["purple", "фиолетовая"], ["pink", "розовая"]];
export const tagTint = tag => state.start.tag_looks?.[tag] || "";
export const openProjects = () => state.start.projects.filter(project => project.status === "active").map(project => [project.key,
  project.title]);

// #/dev/5 is a team, #/dev/p.RailEmpire is one project without a team.
export const scopeOf = id => (id.startsWith("p.") ? { project: id.slice(2) } : { space: Number(id) });
export function place(id, filter = {}) {
  const query = new URLSearchParams(Object.entries(filter).filter(([, value]) => value)).toString();
  return `#/dev/${encodeURIComponent(id)}${query ? `?${query}` : ""}`;
}

// The card adds the code of its record to every action; these operations are about something else and do not know it.
export const actOn = (operation, body) => act(operation, { code: undefined, ...body });
