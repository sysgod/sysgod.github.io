// How own types of records and their states look everywhere: a mark, a pill, a word. The types come with `start`; without them nothing
// changes.
import { html, icon } from "tracker/base";
import { label, state, vocabulary } from "tracker/api";

export const TINTS = { "": "без цвета", gray: "серый", red: "красный", orange: "оранжевый", yellow: "жёлтый", green: "зелёный",
  teal: "бирюзовый", blue: "синий",
  purple: "фиолетовый", pink: "розовый" };

export const ownKinds = () => (state.start?.kinds || []).filter(kind => !kind.trashed);
export const kindOf = id => (id ? (state.start?.kinds || []).find(kind => kind.id === id) || null : null);
export const stageOf = item => kindOf(item.kind)?.states.find(entry => entry.id === item.stage) || null;
export const stageTitle = id => (state.start?.kinds || []).flatMap(kind => kind.states).find(entry => entry.id === id)?.title || id;
export const defaultKind = project => kindOf(state.start?.default_kinds?.[project]);

export function statePill(item) {
  const stage = stageOf(item);
  return stage ? html`<span class="status s-${item.status}" data-tint="${stage.color}">${stage.title}</span>` : html`<span class="status s-${item.status}">${label(item.status)}</span>`;
}

export function kindMark(item) {
  const kind = kindOf(item.kind);
  return html`<span class="type t-${item.type}" title="${kind ? kind.title : vocabulary().types[item.type]}">${icon(kind?.icon || item.type,
    16)}</span>`;
}

// The project's own fields, then those of the type; what the type hides is not shown.
export function fieldsFor(item) {
  const kind = kindOf(item.kind);
  const fields = state.start.projects.find(project => project.key === item.project)?.custom_fields || [];
  const own = kind?.fields || [];
  return [...fields.filter(field => !kind?.hidden.includes(field.name) && !own.some(entry => entry.name === field.name)), ...own];
}
