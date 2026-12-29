// Object kinds of the blocks: one line per block here, the kinds themselves lie in shared/kinds_<block>.mjs (see AGENTS.md, "Новый блок").
// A block's list = { types: { name: { label, defaults, traits, isWidget, isContainer, layer } }, fields: { name: { rule, label } },
// shapes: { kit: { label, shapes } } }. Pure data: no drawing here (shared/drawers.mjs), so the server and the page both take it.
import { CONTAINER_TYPES, OBJECT_TYPES, SHAPE_KITS, SHAPE_LABEL, SHAPES, TRAITS, TYPE_LABEL, WIDGET_TYPES } from "./names.mjs";
import { LOOK_KINDS } from "./kinds_look.mjs";
import { SHELL_KINDS } from "./kinds_shell.mjs";
import { FORMATS_KINDS } from "./kinds_formats.mjs";
import { RECORDS_KINDS } from "./kinds_records.mjs";
import { DOCS_KINDS } from "./kinds_docs.mjs";
import { DECKS_KINDS } from "./kinds_decks.mjs";
import { EXTRAS_KINDS } from "./kinds_extras.mjs";
import { BRAND_KINDS } from "./kinds_brand.mjs";
import { TALK_KINDS } from "./kinds_talk.mjs";
import { DIAGRAMS_KINDS } from "./kinds_diagrams.mjs";
import { DEPEND_KINDS } from "./kinds_depend.mjs";
import { CANVAS_KINDS } from "./kinds_canvas.mjs";
import { APPS_KINDS } from "./kinds_apps.mjs";
import { ACTIVITIES_KINDS } from "./kinds_activities.mjs";
import { PROTOTYPES_KINDS } from "./kinds_prototypes.mjs";
import { MEETING_KINDS } from "./kinds_meeting.mjs";
import { AI_KINDS } from "./kinds_ai.mjs";

const BLOCK_KINDS = [
  LOOK_KINDS,
  SHELL_KINDS,
  FORMATS_KINDS,
  RECORDS_KINDS,
  DOCS_KINDS,
  DECKS_KINDS,
  EXTRAS_KINDS,
  BRAND_KINDS,
  TALK_KINDS,
  DIAGRAMS_KINDS,
  DEPEND_KINDS,
  CANVAS_KINDS,
  APPS_KINDS,
  ACTIVITIES_KINDS,
  PROTOTYPES_KINDS,
  MEETING_KINDS,
  AI_KINDS,
];

export const BLOCK_DEFAULTS = {};
export const BLOCK_LAYERS = {};
export const BLOCK_FIELDS = {};

function addName(map, name, value, what) {
  if (Object.hasOwn(map, name)) {
    throw new Error(`two blocks bring the ${what} "${name}"`);
  }
  map[name] = value;
}

function addType(name, { label, defaults = {}, traits = [], isWidget = false, isContainer = false, layer }) {
  addName(TYPE_LABEL, name, label, "type");
  OBJECT_TYPES.push(name);
  BLOCK_DEFAULTS[name] = defaults;
  traits.forEach(trait => TRAITS[trait].push(name));
  if (isWidget) {
    WIDGET_TYPES.push(name);
  }
  if (isContainer) {
    CONTAINER_TYPES.push(name);
  }
  if (layer !== undefined) {
    BLOCK_LAYERS[name] = layer;
  }
}

for (const { types = {}, fields = {}, shapes = {} } of BLOCK_KINDS) {
  Object.entries(types).forEach(([name, kind]) => addType(name, kind));
  Object.entries(fields).forEach(([name, field]) => addName(BLOCK_FIELDS, name, field, "field"));
  for (const [name, kit] of Object.entries(shapes)) {
    addName(SHAPE_KITS, name, kit, "kit of shapes");
    Object.entries(kit.shapes).forEach(([shape, label]) => addName(SHAPE_LABEL, shape, label, "shape"));
    SHAPES.push(...Object.keys(kit.shapes));
  }
}
