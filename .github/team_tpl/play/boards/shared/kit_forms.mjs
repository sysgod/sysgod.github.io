// Outlines of the added kits (kit_labels.mjs): BPMN 2.0, UML, callouts, DFD, VSM, clouds, electric, plants, ArchiMate, rooms.
// A form is written once in a box of 100 by 100 and stretched; signs from glyphs.mjs keep their proportions.
import { GLYPHS } from "./glyphs.mjs";
import { DIAGRAM_KITS, KIT_LOOKS } from "./kit_labels.mjs";
import { placed } from "./path_box.mjs";
import { circle, ellipse, roundedBox, SHAPE_FORMS } from "./shapes.mjs";

const WHOLE = [0, 0, 1, 1];
const SQUARE = "M0 0h100v100h-100z";
const ROUND = ellipse(0, 0, 100, 100);

// path, extra (lines), marks (filled), dashed: pictures in the box of 100; everything else goes to the form as it is.
const drawn = (path, { extra = "", marks = "", dashed = "", behind = "", ...more } = {}) => (x, y, width, height) => {
  const put = picture => (picture ? placed(picture, x, y, width / 100, height / 100) : undefined);
  return { path: put(path) || "", extra: put(extra), marks: put(marks), dashed: put(dashed), behind: put(behind), inner: WHOLE, ...more };
};
// A sign of 24 by 24 in the middle of a place, never stretched.
const sign = (picture, centerX, centerY, side) => placed(picture, centerX - side / 2, centerY - side / 2, side / 24);

// ---------------------------------------------------------------- BPMN

const ENVELOPE = "M3 6h18v12h-18zM3 6l9 7l9-7";
const SIGNS = {
  message: ENVELOPE, timer: `${circle(12, 12, 9)}M12 6v6l4 2.500M12 3v2M12 19v2M3 12h2M19 12h2`,
  condition: "M5 3h14v18h-14zM8 7.500h8M8 12h8M8 16.500h8", signal: "M12 3.500L21 19h-18z",
  many: "M12 3l9 6.800l-3.500 10.700h-11L3 9.800z", all: "M9.500 3h5v6.500h6.500v5h-6.500V21h-5v-6.500H3v-5h6.500z",
  error: "M4 20l5-14l6 7l5-9l-5 15l-6-7z", escalation: "M12 3l7.500 17.500L12 13.500l-7.500 7z",
  compensation: "M12 5v14l-9-7zM21 5v14l-9-7z", link: "M3 9h10V5l8 7l-8 7v-4H3z",
  cancel: "M5.500 3L12 9.500L18.500 3L21 5.500L14.500 12l6.500 6.500l-2.500 2.500L12 14.500L5.500 21L3 18.500L9.500 12L3 5.500z",
    terminate: circle(12, 12, 8),
};

const event = (kind, name) => (x, y, width, height) => {
  const side = Math.min(width, height);
  const isFilled = ["throw", "end"].includes(kind);
  const ring = ["catch", "throw", "soft"].includes(kind) ? ellipse(x + width * 0.08, y + height * 0.08, width * 0.84, height * 0.84) : "";
  const mark = sign(SIGNS[name], x + width / 2, y + height / 2, side * 0.55);
  return { path: ellipse(x, y, width, height), inner: WHOLE, below: true, thick: kind === "end" ? 2.2 : 1,
    ...(kind === "soft" ? { dash: "dash" } : {}), extra: ring + (isFilled ? "" : mark), marks: isFilled ? mark : undefined };
};
const eventForms = () => Object.fromEntries(Object.keys(DIAGRAM_KITS.bpmn_events.shapes).map(shape => {
  const [, kind, name] = shape.split("_");
  return [shape, event(kind, name)];
}));

const RHOMBUS = "M50 0L100 50L50 100L0 50z";
const gate = picture => (x, y, width, height) => ({ path: placed(RHOMBUS, x, y, width / 100, height / 100), inner: WHOLE, below: true,
  extra: picture ? sign(picture, x + width / 2, y + height / 2, Math.min(width, height) * 0.5) : undefined });
const PENTAGON = "M12 5l6.700 4.900l-2.600 7.900h-8.200l-2.600-7.900z";
const GATE_PLUS = "M10 6h4v4h4v4h-4v4h-4v-4H6v-4h4z";

const BELOW = {
  plus: "M4 4h16v16h-16zM12 7.500v9M7.500 12h9", loop: "M8 19a8 8 0 1 1 6 1M8 14v5H3", parallel: "M6 4v16M12 4v16M18 4v16",
  sequential: "M4 6h16M4 12h16M4 18h16", compensation: "M12 6v12l-9-6zM21 6v12l-9-6z", waves: "M4 13c2.700-5 5.300-5 8 0s5.300 5 8 0",
};
const task = ({ corner = "", bottom = "", isDouble = false, isFilled = false, ...more } = {}) => (x, y, width, height) => ({
  path: roundedBox(x, y, width, height, 12), inner: [corner ? 0.06 : 0, bottom ? 0 : 0.04, corner ? 0.9 : 1, bottom ? 0.82 : 0.96],
  extra: [corner && !isFilled ? sign(corner, x + 20, y + 19, 22) : "", bottom ? sign(BELOW[bottom], x + width / 2, y + height - 14,
    18) : "",
    isDouble ? roundedBox(x + 4, y + 4, width - 8, height - 8, 9) : ""].join("") || undefined,
  marks: corner && isFilled ? sign(corner, x + 20, y + 19, 20) : undefined, ...more });

const PAGE = "M0 0h72l28 25v75h-100zM72 0v25h28";
const data = (extra, marks) => (x, y, width, height) => ({ path: placed(PAGE, x, y, width / 100, height / 100), inner: WHOLE, below: true,
  extra: extra ? sign(extra, x + width * 0.36, y + height * 0.24, Math.min(width, height) * 0.4) : undefined,
  marks: marks ? sign(marks, x + width * 0.36, y + height * 0.24, Math.min(width, height) * 0.4) : undefined });

const BPMN = {
  bpmn_task: task(), bpmn_send: task({ corner: ENVELOPE, isFilled: true }), bpmn_receive: task({ corner: ENVELOPE }),
  bpmn_manual: task({ corner: "M4 11l5-5h3.500l-2.500 3h9.500v2.500M11 11.500h9.500v2.500h-9.500M11 14h8.500v2.500h-8.500M11 "
    + "16.500h7v2.500H8l-4-3z" }),
  bpmn_rule: task({ corner: "M3 5h18v14H3zM3 9.500h18M3 14h18M8.500 9.500v9.500" }),
  bpmn_script: task({ corner: "M8 3h12c-5 4-5 6-2 9s2 6-1 9H5c3-3 4-6 1-9s-3-5 2-9zM8.500 8h6M8.500 12h6M9 16h6" }),
  bpmn_call: task({ thick: 2.2 }), bpmn_subprocess: task({ bottom: "plus" }), bpmn_event_subprocess: task({ bottom: "plus", dash: "dot" }),
  bpmn_transaction: task({ isDouble: true, bottom: "plus" }), bpmn_adhoc: task({ bottom: "waves" }), bpmn_loop: task({ bottom: "loop" }),
  bpmn_parallel: task({ bottom: "parallel" }), bpmn_sequential: task({ bottom: "sequential" }),
  bpmn_compensation: task({ bottom: "compensation" }), bpmn_data: data(), bpmn_data_list: data("M6 4v16M12 4v16M18 4v16"),
  bpmn_data_in: data(SIGNS.link), bpmn_data_out: data("", SIGNS.link),
  bpmn_store: drawn("M0 14c0-19 100-19 100 0v72c0 19-100 19-100 0z",
    { extra: "M0 14c0 19 100 19 100 0M0 25c0 19 100 19 100 0M0 36c0 19 100 19 100 0", inner: [0, 0.3, 1, 0.65] }),
  bpmn_note: drawn("M0 0h100v100h-100z", { isBare: false, isOpen: true, extra: "M20 0h-20v100h20", anchor: "left",
    inner: [0.04, 0, 0.96, 1] }),
  bpmn_group: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 12), inner: WHOLE, valign: "top", dash: "dash",
    isGlass: true }),
  bpmn_conversation: drawn("M25 0h50l25 50l-25 50h-50l-25-50z", { below: true }),
  bpmn_choreography: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 12), inner: [0, 0.22, 1, 0.56],
    extra: `M${x} ${y + height * 0.22}h${width}M${x} ${y + height * 0.78}h${width}` }),
  bpmn_gate: gate(), bpmn_gate_event: gate(`${circle(12, 12, 10)}${circle(12, 12, 8)}${PENTAGON}`),
  bpmn_gate_event_start: gate(`${circle(12, 12, 10)}${PENTAGON}`), bpmn_gate_event_all: gate(`${circle(12, 12, 10)}${GATE_PLUS}`),
  bpmn_gate_complex: gate("M12 3v18M3 12h18M5.600 5.600l12.800 12.800M18.400 5.600L5.600 18.400"),
};

// ---------------------------------------------------------------- UML

const classBox = { isSections: true };
const stick = (x, y, width, height, extra) => ({ path: circle(x + width / 2, y + height / 2, Math.min(width, height) * 0.36), inner: WHOLE,
  below: true, extra });
const UML = {
  uml_usecase: (x, y, width, height) => ({ path: ellipse(x, y, width, height), inner: [0.13, 0.13, 0.74, 0.74] }),
  uml_boundary: drawn(SQUARE, { valign: "top", isGlass: true }),
  uml_state: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 18), inner: WHOLE, isSections: true, isStateBox: true }),
  uml_state_start: (x, y, width, height) => ({ path: ellipse(x, y, width, height), marks: ellipse(x, y, width, height), inner: WHOLE,
    below: true }),
  uml_state_end: (x, y, width, height) => ({ path: ellipse(x, y, width, height), inner: WHOLE, below: true,
    marks: ellipse(x + width * 0.22, y + height * 0.22, width * 0.56, height * 0.56) }),
  uml_choice: gate(), uml_fork: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 3), inner: WHOLE, below: true,
    marks: roundedBox(x, y, width, height, 3) }),
  uml_fork_up: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 3), inner: WHOLE, below: true,
    marks: roundedBox(x, y, width, height, 3) }),
  uml_history: drawn(ROUND, { extra: "M35 28v44M65 28v44M35 50h30", below: true }),
  uml_history_deep: drawn(ROUND, { extra: "M28 28v44M54 28v44M28 50h26M72 30v18M64 34l16 10M80 34l-16 10", below: true }),
  uml_object: drawn(SQUARE, classBox), uml_enum: drawn(SQUARE, classBox), uml_interface_class: drawn(SQUARE, classBox),
  uml_abstract: drawn(SQUARE, classBox),
  uml_node: drawn("M0 14l12-14h88v86l-12 14h-88z", { extra: "M0 14h88v86M88 14l12-14", inner: [0, 0.14, 0.88, 0.86] }),
  uml_artifact: (x, y, width, height) => ({ path: placed(SQUARE, x, y, width / 100, height / 100), inner: [0, 0, 0.86, 1],
    extra: sign("M6 3h8l4.500 4.500V21h-12.500zM14 3v4.500h4.500", x + width - 18, y + 18, 24) }),
  uml_port: drawn(SQUARE, { below: true }),
  uml_required: drawn("M100 0a50 50 0 0 0 0 100", { isOpen: true, extra: "M100 0c-67 0-67 100 0 100M50 50h-50", below: true }),
  uml_activation: drawn(SQUARE, { below: true }),
  uml_destroy: drawn("", { extra: "M0 0L100 100M100 0L0 100", below: true }),
  uml_fragment: (x, y, width, height) => ({ path: placed(SQUARE, x, y, width / 100, height / 100), isGlass: true, valign: "top",
    anchor: "left",
    inner: [0, 0, 0.5, Math.min(0.4, 34 / height)], extra: `M${x} ${y + 30}h${Math.min(110, width * 0.5)}l12 -12v-18` }),
  uml_entity: (x, y, width, height) => stick(x, y, width, height,
    `M${x + width * 0.14} ${y + height * 0.5 + Math.min(width, height) * 0.36}h${width * 0.72}`),
  uml_control: (x, y, width, height) => stick(x, y, width, height, `M${x + width * 0.58} ${y + height * 0.04}l${-width * 0.12} `
    + `${height * 0.1}l${width * 0.12} ${height * 0.1}`),
  uml_border: (x, y, width, height) => stick(x, y, width, height, `M${x} ${y + height * 0.2}v${height * 0.6}M${x} ${y + height / 2}h`
    + `${width / 2 - Math.min(width, height) * 0.36}`),
  uml_signal_send: drawn("M0 0h80l20 50l-20 50h-80z", { inner: [0, 0, 0.85, 1] }),
  uml_signal_receive: drawn("M0 0h100v100h-100l20-50z", { inner: [0.18, 0, 0.82, 1] }),
  uml_collaboration: (x, y, width, height) => ({ path: ellipse(x, y, width, height), inner: [0.13, 0.13, 0.74, 0.74], dash: "dash" }),
};

// ---------------------------------------------------------------- callouts: the tail leads to `tailX, tailY` or to an object

export const TAIL = [0.2, 1.45];
const rootOf = (value, width) => Math.max(0.12, Math.min(0.88, value)) * width;
const tailPoint = (object, x, y, width, height) => (Number.isFinite(object?.tailX) && Number.isFinite(object?.tailY)
  ? [object.x + object.tailX, object.y + object.tailY] : [x + width * TAIL[0], y + height * TAIL[1]]);

// The outline of a bubble with the tail grown out of the side that looks at the point.
function bubble(x, y, width, height, [tailX, tailY], isRound) {
  const [centerX, centerY] = [x + width / 2, y + height / 2];
  if (tailX >= x && tailX <= x + width && tailY >= y && tailY <= y + height) {
    return isRound ? ellipse(x, y, width, height) : roundedBox(x, y, width, height, 14);
  }
  if (isRound) {
    const angle = Math.atan2((tailY - centerY) / height, (tailX - centerX) / width);
    const at = turn => `${centerX + Math.cos(angle + turn) * width / 2} ${centerY + Math.sin(angle + turn) * height / 2}`;
    return `M${at(0.18)}A${width / 2} ${height / 2} 0 1 1 ${at(-0.18)}L${tailX} ${tailY}z`;
  }
  const half = Math.min(16, width * 0.12, height * 0.2);
  const corner = Math.min(14, width / 4, height / 4);
  const isFlat = Math.abs(tailY - centerY) / height >= Math.abs(tailX - centerX) / width;
  const root = isFlat ? x + rootOf((tailX - x) / width, width) : y + rootOf((tailY - y) / height, height);
  const [right, bottom] = [x + width, y + height];
  const top = isFlat && tailY < y ? `H${root - half}L${tailX} ${tailY}L${root + half} ${y}` : "";
  const east = !isFlat && tailX > right ? `V${root - half}L${tailX} ${tailY}L${right} ${root + half}` : "";
  const south = isFlat && tailY > bottom ? `H${root + half}L${tailX} ${tailY}L${root - half} ${bottom}` : "";
  const west = !isFlat && tailX < x ? `V${root + half}L${tailX} ${tailY}L${x} ${root - half}` : "";
  return `M${x + corner} ${y}${top}H${right - corner}Q${right} ${y} ${right} ${y + corner}${east}V${bottom - corner}`
    + `Q${right} ${bottom} ${right - corner} ${bottom}${south}H${x + corner}Q${x} ${bottom} ${x} ${bottom - corner}${west}V${y + corner}`
    + `Q${x} ${y} ${x + corner} ${y}z`;
}
const callout = isRound => (x, y, width, height, object) => ({ path: bubble(x, y, width, height,
  tailPoint(object, x, y, width, height), isRound), inner: isRound ? [0.13, 0.13, 0.74, 0.74] : WHOLE });

const CALLOUTS = {
  callout: callout(false), callout_round: callout(true),
  callout_line: (x, y, width, height, object) => {
    const [tailX, tailY] = tailPoint(object, x, y, width, height);
    const startX = tailX < x ? x : tailX > x + width ? x + width : x + width / 2;
    const startY = startX === x + width / 2 ? (tailY < y ? y : y + height) : y + height / 2;
    return { path: roundedBox(x, y, width, height, 4), inner: WHOLE, extra: `M${startX} ${startY}L${tailX} ${tailY}`,
      marks: circle(tailX, tailY, 4) };
  },
  callout_thought: (x, y, width, height, object) => {
    const [tailX, tailY] = tailPoint(object, x, y, width, height);
    const [centerX, centerY] = [x + width / 2, y + height / 2];
    const cloud = SHAPE_FORMS.cloud(x, y, width, height);
    const isOutside = tailX < x || tailX > x + width || tailY < y || tailY > y + height;
    const along = share => [tailX + (centerX - tailX) * share, tailY + (centerY - tailY) * share];
    const edge = Math.min(1, Math.max(0.05, 1 - Math.min(width / 2 / Math.max(1, Math.abs(tailX - centerX)),
      height / 2 / Math.max(1, Math.abs(tailY - centerY)))));
    return { ...cloud, path: cloud.path + (isOutside ? circle(...along(0), 4) + circle(...along(edge * 0.35), 6)
      + circle(...along(edge * 0.75), 9) : "") };
  },
  bracket_left: drawn("", { extra: "M100 0h-100v100h100", below: true }),
  bracket_right: drawn("", { extra: "M0 0h100v100h-100", below: true }),
  brace_up: drawn("", { extra: "M0 100c0-70 50 0 50-100c0 100 50 30 50 100", below: true }),
  brace_down: drawn("", { extra: "M0 0c0 70 50 0 50 100c0-100 50-30 50-100", below: true }),
  brace_note: (x, y, width, height) => ({ path: "", inner: [Math.min(0.4, 34 / width), 0, 1 - Math.min(0.4, 34 / width), 1], anchor: "left",
    extra: `M${x + 24} ${y}c-14 0-10 ${height * 0.46}-24 ${height / 2}c14 ${height * 0.04} 10 ${height / 2} 24 ${height / 2}` }),
};

// ---------------------------------------------------------------- DFD, VSM

const DFD = {
  dfd_process: (x, y, width, height) => ({ path: ellipse(x, y, width, height), inner: [0.13, 0.13, 0.74, 0.74] }),
  dfd_process_box: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 14), inner: [0, 0.24, 1, 0.76],
    extra: `M${x} ${y + height * 0.24}h${width}` }),
  dfd_many: (x, y, width, height) => ({ path: ellipse(x, y, width, height), inner: [0.13, 0.13, 0.74, 0.74],
    extra: ellipse(x + width * 0.05, y + height * 0.05, width * 0.9, height * 0.9) }),
  dfd_store: drawn(SQUARE, { isOpen: true, extra: "M0 0h100M0 100h100" }),
  dfd_store_open: drawn(SQUARE, { isOpen: true, extra: "M100 0h-100v100h100M18 0v100", inner: [0.18, 0, 0.82, 1] }),
  dfd_entity: drawn(SQUARE), dfd_entity_double: drawn(SQUARE, { extra: "M0 6h94v94" }),
  dfd_trust: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 18), inner: WHOLE, valign: "top", dash: "dash",
    isGlass: true }),
};

const VSM = {
  vsm_process: drawn(SQUARE, { extra: "M0 30h100", inner: [0, 0, 1, 0.3] }),
  vsm_shared: drawn(SQUARE, { extra: "M0 30h100M15 30L0 50M32 30L0 72M49 30L0 94M66 30L13 100M83 30L30 100M100 30L47 100M100 53L64 "
    + "100M100 76L81 100",
    inner: [0, 0, 1, 0.3] }),
  vsm_data: drawn(SQUARE, { isSections: true }),
  vsm_factory: drawn("M0 100V35L33 0V35L66 0V35L100 0V100z", { inner: [0, 0.36, 1, 0.64] }),
  vsm_inventory: drawn("M50 0L100 100H0z", { extra: "M50 38v42M42 38h16M42 80h16", below: true }),
  vsm_push: drawn("M0 30h72v-30l28 50l-28 50v-30h-72z", { marks: "M10 30h12v40h-12zM34 30h12v40h-12zM58 30h12v40h-12z", below: true }),
  vsm_pull: drawn("", { extra: "M80 12A45 45 0 1 0 95 55M95 55L82 42M95 55L108 42", below: true }),
  vsm_supermarket: drawn("", { extra: "M100 0h-100v100h100M0 33h100M0 67h100M100 0v0", below: true }),
  vsm_buffer: drawn(SQUARE, { extra: "M0 33h100M0 67h100", below: true }),
  vsm_fifo: drawn("", { extra: "M0 0h100M0 100h100M82 50h18M92 38l8 12l-8 12", inner: [0, 0.1, 0.8, 0.8] }),
  vsm_truck: drawn("M0 10h62v65h-62zM62 32h22l16 20v23h-38z", { extra: `${circle(20, 82, 11)}${circle(80, 82, 11)}`,
    inner: [0, 0.1, 0.62, 0.65] }),
  vsm_kanban: drawn("M0 0h78l22 25v75h-100z", { extra: "M78 0v25h22" }),
  vsm_kanban_move: drawn("M0 0h78l22 25v75h-100z", { extra: "M78 0v25h22M0 70L30 100M0 40L60 100M0 10L90 100M20 0L100 80M50 0L100 50" }),
  vsm_kanban_post: drawn("", { extra: "M0 0v45h100v-45M50 45v55M25 100h50", below: true }),
  vsm_signal: drawn("M0 0h100L50 100z", { inner: [0.2, 0, 0.6, 0.55] }),
  vsm_control: drawn(SQUARE, { extra: "M0 30h100", inner: [0, 0, 1, 0.3] }),
  vsm_level: drawn(SQUARE, { extra: "M8 50a10 22 0 1 0 20 0a10 22 0 1 0-20 0M32 28L48 72M48 28L32 72M52 50a10 22 0 1 0 20 0a10 22 0 1 "
    + "0-20 0"
    + "M76 28L92 72M92 28L76 72", below: true }),
  vsm_kaizen: drawn("M50 0L60 22L84 8L78 32L100 38L82 54L98 76L72 74L68 100L50 80L30 100L28 74L2 78L18 54L0 38L22 32L16 8L40 22z",
    { inner: [0.2, 0.26, 0.6, 0.48] }),
  vsm_operator: drawn("M20 100a32 45 0 0 1 60 0z", { behind: circle(50, 30, 26), extra: circle(50, 30, 26), below: true }),
  vsm_timeline: drawn("", { extra: "M0 100h20v-100h25v100h25v-100h30", below: true }),
  vsm_electronic: drawn("", { extra: "M0 80L55 80L42 25L100 25M88 12L100 25L88 38", below: true }),
  vsm_eyes: drawn("", { extra: `${circle(25, 50, 22)}${circle(75, 50, 22)}M47 50h6`, marks: `${circle(25, 50, 8)}${circle(75, 50, 8)}`,
    below: true }),
  vsm_cell: drawn("M0 0h100v100h-28v-68h-44v68h-28z", { below: true }),
};

// ---------------------------------------------------------------- clouds and programs: a coloured tile with a sign, the name below

const service = ({ glyph }) => (x, y, width, height) => {
  const side = Math.min(width, height);
  const isWord = glyph[0] === "=";
  const word = glyph.slice(1);
  return { path: roundedBox(x, y, width, height, side * 0.16), inner: WHOLE, below: true, isSign: true,
    ...(isWord ? { words: [{ text: word, x: x + width / 2, y: y + height / 2 + side * (word.length > 3 ? 0.09 : 0.13),
      size: side * (word.length > 3 ? 0.27 : word.length > 2 ? 0.34 : 0.4) }] }
      : { extra: sign(GLYPHS[glyph], x + width / 2, y + height / 2, side * 0.68) }) };
};

// ---------------------------------------------------------------- electric

const wires = extra => drawn("", { extra, below: true });
const meter = picture => drawn("M20 50a30 50 0 1 0 60 0a30 50 0 1 0-60 0z", { extra: `M0 50h20M80 50h20${picture}`, below: true });
const logic = (path, extra) => drawn(path, { extra: `M0 28h22M0 72h22${extra}`, below: true });
const AND_BODY = "M20 5h28c42 0 42 90 0 90h-28z";
const OR_BODY = "M18 5c35 0 52 15 64 45c-12 30-29 45-64 45c12-30 12-60 0-90z";
const bubbleAt = middle => circle(middle, 50, 5);
const ELECTRIC = {
  el_resistor: wires("M0 50h15l5-35l10 70l10-70l10 70l10-70l10 70l10-70l5 35h15"),
  el_resistor_box: drawn("M20 20h60v60h-60z", { extra: "M0 50h20M80 50h20", below: true }),
  el_variable: drawn("M20 30h60v40h-60z", { extra: "M0 50h20M80 50h20M25 95L75 5M75 5L63 11M75 5L72 22", below: true }),
  el_capacitor: wires("M0 50h43M43 10v80M57 10v80M57 50h43"),
  el_capacitor_polar: wires("M0 50h43M43 10v80M62 10c-10 25-10 55 0 80M55 50h45M20 15v20M10 25h20"),
  el_inductor: wires("M0 60h12c0-45 19-45 19 0c0-45 19-45 19 0c0-45 19-45 19 0c0-45 19-45 19 0h12"),
  el_diode: drawn("M30 15v70L70 50z", { extra: "M0 50h30M70 50h30M70 15v70", below: true }),
  el_led: drawn("M30 25v60L70 55z", { extra: "M0 55h30M70 55h30M70 25v60M55 20L65 2M65 2l-7 5M65 2v11M72 20L82 2M82 2l-7 5M82 2v11",
    below: true }),
  el_zener: drawn("M30 15v70L70 50z", { extra: "M0 50h30M70 50h30M60 10l10 5v70l10 5", below: true }),
  el_transistor: drawn(ellipse(15, 8, 75, 84), { extra: "M0 50h38M38 25v50M38 40L70 18V0M38 60L70 82V100M70 82l-14-2M70 82l-6-13",
    below: true }),
  el_transistor_pnp: drawn(ellipse(15, 8, 75, 84), { extra: "M0 50h38M38 25v50M38 40L70 18V0M38 60L70 82V100M44 64l13 2M44 64l5 13",
    below: true }),
  el_mosfet: drawn(ellipse(15, 8, 75, 84),
    { extra: "M0 65h32M32 30v40M42 25v14M42 43v14M42 61v14M42 32h28V0M42 68h28v32M42 50h28v18M42 50l12-7M42 50l12 7",
    below: true }),
  el_battery: wires("M0 50h30M30 15v70M40 32v36M55 15v70M65 32v36M65 50h35"),
  el_source: meter("M34 50h12M40 38v24M56 50h12"), el_source_ac: meter("M32 50c6-24 12-24 18 0s12 24 18 0"),
  el_ground: wires("M50 0v45M10 45h80M25 65h50M40 85h20"),
  el_switch: wires(`M0 60h22M78 60h22M26 58L74 25${circle(25, 60, 4)}${circle(75, 60, 4)}`),
  el_button: wires(`M0 65h22M78 65h22M22 42h56M50 42V15M38 15h24${circle(25, 65, 4)}${circle(75, 65, 4)}`),
  el_fuse: drawn("M20 25h60v50h-60z", { extra: "M0 50h100", below: true }), el_lamp: meter("M29 18L71 82M71 18L29 82"),
  el_motor: meter("M37 70V32l13 24l13-24v38"), el_voltmeter: meter("M38 32l12 38l12-38"), el_ammeter: meter("M37 70l13-40l13 40M42 57h16"),
  el_transformer: wires("M0 10h30c18 0 18 20 0 20c18 0 18 20 0 20c18 0 18 20 0 20c18 0 18 20 0 20H0M100 10H70c-18 0-18 20 0 20c-18 0-18 "
    + "20 0 20"
    + "c-18 0-18 20 0 20c-18 0-18 20 0 20h30M47 5v90M53 5v90"),
  el_relay: drawn("M5 40h30v35h-30z", { extra: "M20 0v40M20 75v25M5 75L35 40M65 100V68M65 68L48 28M65 32V0M35 57h18", below: true }),
  el_opamp: drawn("M15 5v90L85 50z", { extra: "M0 28h15M0 72h15M85 50h15M20 28h10M20 72h10M25 65v14", below: true }),
  el_and: logic(AND_BODY, "M80 50h20"), el_or: logic(OR_BODY, "M82 50h18"),
  el_not: drawn("M18 10v80L76 50z", { extra: `M0 50h18${bubbleAt(81)}M86 50h14`, below: true }),
  el_nand: logic(AND_BODY, `${bubbleAt(85)}M90 50h10`), el_nor: logic(OR_BODY, `${bubbleAt(87)}M92 50h8`),
  el_xor: logic(OR_BODY, "M10 5c12 30 12 60 0 90M82 50h18"), el_joint: (x, y, width, height) => ({ path: ellipse(x, y, width, height),
    marks: ellipse(x, y, width, height), inner: WHOLE, below: true }),
  el_antenna: wires("M50 100V20M50 55L15 10M50 55L85 10M15 10h70"),
};

// ---------------------------------------------------------------- plants, ArchiMate, rooms

const VALVE = "M0 25v50L50 50zM100 25v50L50 50z";
const PLANT = {
  pl_tank: drawn("M0 15h100v75c0 12-100 12-100 0z", { extra: "M0 15c0-18 100-18 100 0", inner: [0, 0.2, 1, 0.7] }),
  pl_vessel: drawn("M15 0h70c20 0 20 100 0 100h-70c-20 0-20-100 0-100z", { extra: "M15 0v100M85 0v100" }),
  pl_column: drawn("M0 12c0-16 100-16 100 0v76c0 16-100 16-100 0z", { extra: "M0 25h100M0 40h100M0 55h100M0 70h100", below: true }),
  pl_reactor: drawn("M5 15c0-15 90-15 90 0v65c0 25-90 25-90 0z", { extra: "M50 0v65M28 62c0 14 22 14 22 0c0 14 22 14 22 0", below: true }),
  pl_pump: drawn("M5 45a40 40 0 1 1 80 0a40 40 0 1 1-80 0z", { extra: "M45 5h55v25h-20M20 78L5 100h80L72 74", below: true }),
  pl_compressor: drawn(ROUND, { extra: "M15 15L95 32M15 85L95 68", below: true }), pl_valve: drawn(VALVE, { below: true }),
  pl_valve_control: drawn("M0 45v50L50 70zM100 45v50L50 70z", { extra: "M50 70V25M25 25c0-32 50-32 50 0z", below: true }),
  pl_valve_check: drawn("M0 25v50L100 25v50z", { marks: circle(22, 50, 6), below: true }),
  pl_exchanger: drawn(ROUND, { extra: "M0 50h25l12-28l26 56l12-28h25", below: true }),
  pl_filter: drawn("M50 0L100 50L50 100L0 50z", { dashed: "M50 0v100", below: true }),
  pl_conveyor: drawn("M15 30h70c20 0 20 40 0 40h-70c-20 0-20-40 0-40z",
    { extra: `${circle(16, 50, 9)}${circle(50, 50, 9)}${circle(84, 50, 9)}`,
    below: true }),
  pl_robot: wires(`M10 95h40M30 95V70L60 35L90 45M90 45l8-10M90 45l8 8${circle(30, 66, 6)}${circle(60, 33, 6)}`),
  pl_machine: drawn("M0 25h60v-25h40v100h-100z", { extra: "M0 80h100M68 15h24M68 30h24M12 40h36v25h-36z", below: true }),
  pl_sensor: drawn(ROUND), pl_controller: drawn(SQUARE, { extra: "M50 0a50 50 0 0 1 0 100a50 50 0 0 1 0-100" }),
  pl_boiler: drawn("M0 100V40L30 15V0h40v15l30 25v60z", { extra: "M50 85c-18-12-8-26 0-38c8 12 18 26 0 38z", below: true }),
  pl_cooler: drawn("M20 0h60c-8 35 0 70 20 100h-100c20-30 28-65 20-100z", { extra: "M28 30h44M25 55h50M14 80h72", below: true }),
  pl_silo: drawn("M10 15c0-20 80-20 80 0v50L60 100h-20L10 65z", { extra: "M10 65h80", inner: [0.1, 0.15, 0.8, 0.5] }),
  pl_mixer: drawn("M0 20h100L65 85h-30z", { extra: "M50 0v55M30 55h40M35 45v20M65 45v20", below: true }),
  pl_flow: drawn(ROUND, { extra: "M20 50h60M65 38l15 12l-15 12", below: true }),
  pl_warehouse: drawn("M0 100V35L50 0L100 35V100z", { extra: "M20 100V50h60v50M20 62h60M20 75h60M20 88h60", below: true }),
};

// ArchiMate: the outline tells the kind (behaviour is round, things are square, motives have cut corners), the sign stands in the corner.
const CUT = "M10 0h80l10 14v72l-10 14h-80l-10-14v-14v-58z";
const layer = (outline, glyph) => (x, y, width, height) => ({
  path: outline === "round" ? roundedBox(x, y, width, height, 16) : placed(outline === "cut" ? CUT : SQUARE, x, y, width / 100,
    height / 100),
  inner: [0.02, 0.1, 0.86, 0.9], extra: sign(glyph, x + width - 18, y + 17, 20) });
const ARROW_BIG = "M3 9h10V5l8 7l-8 7v-4H3z";
const FUNCTION = "M12 4l8 5v11l-8-5l-8 5V9z";
const OVAL = "M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7z";
const ARCHIMATE = {
  am_actor: layer("square", GLYPHS.user), am_role: layer("square", "M7 6h11c4 0 4 12 0 12H7c-4 0-4-12 0-12zM18 6c-4 0-4 12 0 12"),
  am_process: layer("round", ARROW_BIG), am_function: layer("round", FUNCTION), am_service: layer("round", OVAL),
  am_object: layer("square", "M3 5h18v14H3zM3 9.500h18"), am_event: layer("round", "M3 6h13a6 6 0 0 1 0 12H3l4-6z"),
  am_product: layer("square", "M3 5h18v14H3zM3 5h9v5H3"), am_contract: layer("square", "M3 5h18v14H3zM3 9.500h18M3 15h18"),
  am_app_component: layer("square", "M8 3h12v18H8zM4 7h8v3H4zM4 14h8v3H4z"), am_app_function: layer("round", FUNCTION),
  am_app_service: layer("round", OVAL), am_app_interface: layer("square", `${circle(16, 12, 5)}M3 12h8`),
  am_data: layer("square", "M3 5h18v14H3zM3 9.500h18"), am_node: layer("square", "M3 8l4-4h14v12l-4 4H3zM3 8h14v12M17 8l4-4"),
  am_device: layer("square", GLYPHS.desktop), am_software: layer("square", `${circle(10, 14, 7)}M10 5a8 8 0 0 1 9 9`),
  am_tech_service: layer("round", OVAL), am_artifact: layer("square", GLYPHS.file), am_network: layer("square", GLYPHS.graph),
  am_goal: layer("cut", `${circle(12, 12, 9)}${circle(12, 12, 5)}${circle(12, 12, 1.5)}`),
  am_driver: layer("cut", `${circle(12, 12, 6)}M12 3v18M3 12h18M5.600 5.600l12.800 12.800M18.400 5.600L5.600 18.400`),
  am_requirement: layer("cut", "M7 6h15l-5 12H2z"), am_principle: layer("cut", "M5 4h14v16H5zM12 7v7M12 16.500v1"),
  am_capability: layer("round", "M3 15h6v6H3zM9 15h6v6H9zM15 15h6v6h-6zM9 9h6v6H9zM15 9h6v6h-6zM15 3h6v6h-6z"),
  am_work: layer("round", GLYPHS.sync), am_plateau: layer("square", "M8 6h13M5.500 12h13M3 18h13"),
  am_gap: layer("square", `${circle(12, 12, 7)}M2 10h20M2 14h20`),
};

const FLOOR = {
  fl_room: drawn(SQUARE, { thick: 3 }), fl_wall: (x, y, width, height) => ({ path: placed(SQUARE, x, y, width / 100, height / 100),
    marks: placed(SQUARE, x, y, width / 100, height / 100), inner: WHOLE, below: true }),
  fl_door: wires("M0 100V0A100 100 0 0 1 100 100M0 100h100"),
    fl_door_double: wires("M0 100V0A50 100 0 0 1 50 100A50 100 0 0 1 100 0V100M0 100h100"),
  fl_window: drawn(SQUARE, { extra: "M0 33h100M0 67h100", below: true }),
  fl_stairs: drawn(SQUARE, { extra: "M12 0v100M25 0v100M37 0v100M50 0v100M62 0v100M75 0v100M87 0v100M5 50h88M84 40l10 10l-10 10",
    below: true }),
  fl_lift: drawn(SQUARE, { extra: "M0 0L100 100M100 0L0 100", below: true }),
  fl_desk: drawn("M0 0h100v55h-100z", { extra: `${roundedBox(32, 65, 36, 32, 8)}M38 100h24M30 12h40v25h-40z`, below: true }),
  fl_table_round: drawn(ellipse(15, 15, 70, 70), { extra: `${ellipse(40, 0, 20, 12)}${ellipse(40, 88, 20, 12)}${ellipse(0, 40, 12, 20)}`
    + ellipse(88, 40, 12, 20) }),
  fl_meeting: drawn("M10 20h80v60h-80z", { extra: "M18 4h16v11h-16zM42 4h16v11h-16zM66 4h16v11h-16zM18 85h16v11h-16zM42 85h16v11h-16zM66 "
    + "85h16v11h-16z" }),
  fl_chair: drawn(roundedBox(10, 20, 80, 80, 14), { extra: roundedBox(5, 0, 90, 18, 9), below: true }),
  fl_sofa: drawn(roundedBox(0, 0, 100, 100, 12), { extra: "M0 32h100M14 32v68M86 32v68M50 32v68", below: true }),
  fl_bed: drawn(roundedBox(0, 0, 100, 100, 5), { extra: `${roundedBox(8, 6, 38, 18, 5)}${roundedBox(54, 6, 38, 18, 5)}M0 34h100`,
    below: true }),
  fl_wardrobe: drawn(SQUARE, { extra: "M50 0v100M42 45v10M58 45v10", below: true }),
  fl_toilet: drawn(ellipse(12, 28, 76, 72), { extra: `${roundedBox(5, 0, 90, 26, 5)}${ellipse(26, 40, 48, 48)}`, below: true }),
  fl_sink: drawn(roundedBox(0, 0, 100, 100, 10), { extra: `${ellipse(14, 25, 72, 62)}M50 8v26M40 8h20`, below: true }),
  fl_bath: drawn(SQUARE, { extra: `${roundedBox(7, 12, 86, 76, 38)}${circle(20, 50, 4)}`, below: true }),
  fl_stove: drawn(SQUARE, { extra: `${circle(28, 28, 16)}${circle(72, 28, 16)}${circle(28, 72, 16)}${circle(72, 72, 16)}`, below: true }),
  fl_fridge: drawn(SQUARE, { extra: "M0 38h100M12 14v14M12 50v22", below: true }),
  fl_plant: drawn(ROUND, { extra: "M50 50L50 5M50 50L88 25M50 50L88 75M50 50V95M50 50L12 75M50 50L12 25", below: true }),
  fl_column: drawn(SQUARE, { extra: "M0 0L100 100M100 0L0 100", below: true }),
  fl_socket: drawn("M0 50a50 50 0 0 1 100 0z", { extra: "M50 50v50M0 50h100M25 100h50", below: true }),
};

export const KIT_FORMS = { ...BPMN, ...eventForms(), ...UML, ...CALLOUTS, ...DFD, ...VSM, ...ELECTRIC, ...PLANT, ...ARCHIMATE, ...FLOOR,
  ...Object.fromEntries(Object.entries(KIT_LOOKS).map(([shape, look]) => [shape, service(look)])) };
