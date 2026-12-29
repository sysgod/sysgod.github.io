// How the types and shapes of the blocks are drawn: one line per block here, the drawing itself lies in shared/draw_<block>.mjs.
// A block's drawers = { types: { name: { draw(object, context, layout), layout?(object, objects), describe?(object, objects), tip? } },
// shapes: { name: form } }. Take helpers from shared/parts.mjs, never from draw.mjs: that one imports this list.
import { SHAPE_FORMS } from "./shapes.mjs";
import { FORMATS_LOOKS } from "./draw_formats.mjs";
import { RECORDS_LOOKS } from "./draw_records.mjs";
import { DOCS_LOOKS } from "./draw_docs.mjs";
import { DECKS_LOOKS } from "./draw_decks.mjs";
import { EXTRAS_LOOKS } from "./draw_extras.mjs";
import { BRAND_LOOKS } from "./draw_brand.mjs";
import { TALK_LOOKS } from "./draw_talk.mjs";
import { DIAGRAMS_LOOKS } from "./draw_diagrams.mjs";
import { CANVAS_LOOKS } from "./draw_canvas.mjs";
import { APPS_LOOKS } from "./draw_apps.mjs";
import { ACTIVITIES_LOOKS } from "./draw_activities.mjs";
import { PROTOTYPES_LOOKS } from "./draw_prototypes.mjs";
import { MEETING_LOOKS } from "./draw_meeting.mjs";
import { AI_LOOKS } from "./draw_ai.mjs";

const BLOCK_LOOKS = [
  FORMATS_LOOKS,
  RECORDS_LOOKS,
  DOCS_LOOKS,
  DECKS_LOOKS,
  EXTRAS_LOOKS,
  BRAND_LOOKS,
  TALK_LOOKS,
  DIAGRAMS_LOOKS,
  CANVAS_LOOKS,
  APPS_LOOKS,
  ACTIVITIES_LOOKS,
  PROTOTYPES_LOOKS,
  MEETING_LOOKS,
  AI_LOOKS,
];

export const BLOCK_DRAWERS = {};
for (const { types = {}, shapes = {} } of BLOCK_LOOKS) {
  Object.assign(BLOCK_DRAWERS, types);
  Object.assign(SHAPE_FORMS, shapes);
}
