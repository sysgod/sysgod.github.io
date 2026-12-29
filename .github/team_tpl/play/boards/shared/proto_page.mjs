// A prototype as a page: every screen a sheet with pictures of its parts, and over them the real fields, sliders and switches of a browser.
// The same description becomes a show on the page (proto_show.mjs) and a file HTML. Nothing in it can run: switches work by CSS alone, links
// lead only to other screens, and every word of a person goes through escapeXml.
import { fillColor, lettersOn } from "./colors.mjs";
import { partsOf, THEMES } from "./draw.mjs";
import { stackOf } from "./fonts.mjs";
import { isSolid } from "./objects.mjs";
import { deviceOf, viewOf } from "./proto_devices.mjs";
import { drawPart } from "./proto_draw.mjs";
import { cellsOf, entriesOf, letterOf, PARTS } from "./proto_parts.mjs";
import { firstScreen, linksOf, partsOfScreen, screensOf } from "./proto_screens.mjs";
import { lightOf, quiet, readable, skinOf } from "./proto_skins.mjs";
import { escapeXml, partToSvg } from "./svg.mjs";

export const PAGE_TAGS = ["section", "div", "span", "a", "label", "input", "textarea", "select", "option", "nav", "p", "b", "h2"];
const EMPTY = ["input"];
const node = (tag, look = {}, ...children) => ({ tag, look, children: children.flat().filter(Boolean) });
const round = value => Math.round(value * 100) / 100;
// Every size counts in shares of the screen, so the page fits any window without a script.
const unit = value => `calc(var(--one) * ${round(value)})`;
const boxed = (box, from, more = "") => `left:${unit(box.x - from.x)};top:${unit(box.y - from.y)};width:${unit(box.width)};height:${unit(box.height)};${more}`;

const drawing = (part, skin, { pictures }) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${round(part.x)} ${round(part.y)} ${round(part.width)} `
  + `${round(part.height)}" aria-hidden="true" font-family="${escapeXml(stackOf("sans"))}">`
  + `${drawPart(part, skin).map(piece => partToSvg(piece, pictures)).join("")}</svg>`;
const face = (part, skin, look, type = "proto-face") => node("span", { class: type }, { svg: drawing(part, skin, look) });

const nameOf = part => part.text || entriesOf(part).map(entry => entry.text).filter(Boolean).join(", ") || PARTS[part.piece]?.label || "часть";

// ---------------------------------------------------------------- what a person may touch

// The colours of a live part are those of its screen, said on the part itself: neither the theme of the page around nor the dark mode of a
// browser may change them.
const inkOf = (part, skin) => (part.textColor ? fillColor(part.textColor) : readable(skin.ink, skin.plate));
const inksOf = (part, skin) => `--ink:${inkOf(part, skin)};--hint:${quiet(inkOf(part, skin), skin.plate)};`;

function typed(part, skin, look) {
  const letter = letterOf(part);
  const style = `${inksOf(part, skin)}font-size:${unit(letter)};padding:0 ${unit(letter * (part.piece === "area" ? 0.9 : 2.2))} 0 ${unit(letter * 0.9)};`
    + (part.piece === "area" ? `padding-top:${unit(letter * 0.7)};` : "") + `font-family:${stackOf(skin.font)}`;
  const given = { class: "proto-typed", style, placeholder: part.text || "", "aria-label": nameOf(part), maxlength: "2000", autocomplete: "off" };
  const type = { password: "password", date: "date", search: "search" }[part.piece] || "text";
  return [face({ ...part, text: "" }, skin, look), part.piece === "area" ? node("textarea", given) : node("input", { type, ...given })];
}

function chosen(part, skin) {
  const letter = letterOf(part);
  const style = `${inksOf(part, skin)}font-size:${unit(letter)};padding:0 ${unit(letter * 2.2)} 0 ${unit(letter * 0.9)};`
    + `font-family:${stackOf(skin.font)}`;
  return node("select", { class: "proto-typed", style, "aria-label": nameOf(part) }, part.text ? node("option", { value: "" }, part.text) : null,
    entriesOf(part).map((entry, index) => node("option", { value: String(index + 1) }, entry.text)));
}

const turned = (part, skin, look) => node("label", { class: "proto-turn", "aria-label": nameOf(part) },
  node("input", { type: "checkbox", ...(part.isOn ? { checked: "" } : {}), "aria-label": nameOf(part) }), face({ ...part, isOn: false }, skin, look, "proto-face proto-off"),
  face({ ...part, isOn: true }, skin, look, "proto-face proto-on"));

// One of several: a radio for every state, its picture, and a place to press for every entry that leads nowhere.
function picked(part, skin, look, cells, shift = 0) {
  const states = cells.map((_, index) => ({ ...part, partValue: index + shift }));
  const current = Math.max(0, Math.min(cells.length - 1, (part.partValue ?? 0) - shift));
  const name = `pick_${part.id}`;
  return [...states.map((_, index) => node("input", { type: "radio", class: `proto-pick at${index}`, name, id: `${name}_${index}`,
    ...(index === current ? { checked: "" } : {}), "aria-label": entriesOf(part)[index]?.text || `${index + shift}` })),
    ...states.map((state, index) => face(state, skin, look, `proto-face proto-state at${index}`)),
    ...cells.map((cell, index) => (part.goItems?.[index] ? null : node("label", { class: "proto-spot", for: `${name}_${index}`, style: boxed(cell, part) })))];
}

const starCells = (part, count) => Array.from({ length: count }, (_, index) => ({ x: part.x + part.width * index / count, y: part.y,
  width: part.width / count, height: part.height }));

function slid(part, skin, look) {
  const letter = letterOf(part);
  const accent = part.color ? fillColor(part.color) : skin.accent;
  return [face({ ...part, piece: "text", align: "left", textSize: letter, height: letter * 1.5 }, skin, look, "proto-face proto-words"),
    node("input", { type: "range", min: "0", max: "100", value: String(part.partValue ?? 0), "aria-label": nameOf(part), class: "proto-slide",
      style: `accent-color:${accent};height:${unit(letter * 1.6)}` })];
}

const LIVE = {
  type: typed,
  choose: (part, skin, look) => [face({ ...part, text: "" }, skin, look), chosen(part, skin)],
  turn: turned,
  pick: (part, skin, look) => picked(part, skin, look, cellsOf(part)),
  rate: (part, skin, look) => picked(part, skin, look, starCells(part, part.piece === "stars" ? 3 : 5), 1),
  slide: slid,
  // With hands (the show) − and + are pressed; a file without scripts has only the number itself, so it does not draw them.
  step: (part, skin, look) => [face(look.hasHands ? { ...part, partValue: "" } : { ...part, piece: "field", text: "", partIcon: undefined }, skin, look),
    ...(look.hasHands ? [[-1, "Меньше"], [1, "Больше"]].map(([by, words]) => node("span", { class: "proto-spot", role: "button", "data-step": String(by),
      "aria-label": words, style: `top:0;height:100%;width:33%;${by < 0 ? "left:0" : "right:0"}` })) : []), node("input", { type: "number", min: "0",
    value: String(part.partValue ?? 0), class: `proto-typed proto-count${look.hasHands ? " is-between" : ""}`, "aria-label": nameOf(part), style: `${inksOf(part, skin)}font-size:`
      + `${unit(letterOf(part))};font-family:${stackOf(skin.font)}` })],
};

function partNode(part, screen, skin, look) {
  const { live } = PARTS[part.piece] || {};
  const goal = look.goalOf(part.goTo, screen);
  const inside = live && !goal ? LIVE[live](part, skin, look) : face(part, skin, look);
  const cells = (part.goItems || []).map((wanted, index) => [look.goalOf(wanted, screen), cellsOf(part)[index], index]).filter(([to, cell]) => to && cell);
  const way = part.goBy || "none";
  return node(goal ? "a" : "div", { class: "proto-part", "data-part": part.id, style: `${boxed(part, screen)}${part.opacity === undefined ? "" : `opacity:${part.opacity};`}`
    + `${part.angle ? `transform:rotate(${Number(part.angle)}deg)` : ""}`, ...(goal ? { href: goal, "data-way": way, "aria-label": nameOf(part) } : {}) }, inside,
  cells.map(([to, cell, index]) => node("a", { class: "proto-spot", href: to, "data-way": way, style: boxed(cell, part),
    "aria-label": entriesOf(part)[index].text || nameOf(part) })));
}

// A sticky, a shape or a picture that somebody has put on the screen is shown as it is on the board.
function thingNode(object, screen, objects, { pictures }) {
  if (!isSolid(object) || !Number.isFinite(object.width)) {
    return null;
  }
  const pieces = partsOf(object, { objects, theme: THEMES.light }).filter(piece => piece.far === undefined);
  return node("div", { class: "proto-part", style: `${boxed(object, screen)}${object.angle ? `transform:rotate(${Number(object.angle)}deg)` : ""}` },
    node("span", { class: "proto-face" }, { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${round(object.x)} ${round(object.y)} ${round(object.width)} `
      + `${round(object.height)}" aria-hidden="true" font-family="${escapeXml(stackOf("sans"))}">${pieces.map(piece => partToSvg(piece, pictures)).join("")}</svg>` }));
}

function screenNode(screen, objects, skin, look) {
  const view = viewOf(screen);
  const ground = screen.color ? fillColor(screen.color) : skin.ground;
  const parts = partsOfScreen(screen, objects).filter(object => !object.hidden);
  const drawn = parts.map(object => (object.type === "part" ? partNode(object, screen, skin, look) : thingNode(object, screen, objects, look)))
    .filter(Boolean);
  const under = screen.file && look.pictures?.get(screen.file) ? node("span", { class: "proto-face" }, { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 `
    + `${screen.width} ${screen.height}">${partToSvg({ picture: screen.file, x: 0, y: 0, width: screen.width, height: screen.height, isCover: true },
      look.pictures)}</svg>` }) : null;
  return node("section", { class: "proto-screen", id: look.idOf(screen.id), "data-screen": screen.id, "aria-label": screen.text || "Экран",
    style: `--one:min(100vw / ${view.width}, 100vh / ${view.height});--wide:${view.width};--high:${view.height};background:${ground};color:${lettersOn(ground)};color-scheme:${lightOf(ground) > 0.4 ? "only light" : "dark"};`
      + `width:${unit(view.width)};height:${unit(view.height)}` }, node("div", { class: "proto-sheet", style: `width:${unit(screen.width)};height:${unit(screen.height)}` },
    under, drawn));
}

export const SHOW_CSS = `
.proto-screen { position: relative; overflow: auto; overflow-x: hidden; scrollbar-width: none; }
.proto-sheet { position: relative; overflow: hidden; }
.proto-part { position: absolute; display: block; color: inherit; }
.proto-face { position: absolute; inset: 0; display: block; pointer-events: none; }
.proto-face svg { display: block; width: 100%; height: 100%; overflow: visible; }
.proto-words { bottom: auto; }
.proto-words svg { height: auto; }
a.proto-part, .proto-spot, .proto-turn { cursor: pointer; }
.proto-spot { position: absolute; }
a.proto-part:focus-visible, .proto-spot:focus-visible, .proto-typed:focus-visible { outline: 3px solid #4c9ff0; outline-offset: 2px; }
.proto-typed { position: absolute; inset: 0; width: 100% !important; height: 100% !important; min-height: 0 !important; box-sizing: border-box; margin: 0;
  border: 0 !important; background: none !important; box-shadow: none !important; resize: none; appearance: none; border-radius: 0; }
.proto-typed, .proto-typed:focus, .proto-typed:hover { color: var(--ink) !important; -webkit-text-fill-color: var(--ink); caret-color: var(--ink); }
.proto-typed::placeholder { color: var(--hint) !important; -webkit-text-fill-color: var(--hint); opacity: 1 !important; }
.proto-typed option { color: #1f2329; background: #ffffff; }
.proto-count { text-align: center; padding: 0; appearance: auto; }
.proto-count.is-between { left: 33%; width: 34% !important; appearance: textfield; }
.proto-turn { position: absolute; inset: 0; }
.proto-turn input, .proto-pick { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; pointer-events: none; }
.proto-turn input:checked ~ .proto-off, .proto-turn input:not(:checked) ~ .proto-on, .proto-state { display: none; }
.proto-turn:focus-within { outline: 3px solid #4c9ff0; outline-offset: 2px; }
${Array.from({ length: 24 }, (_, index) => `.proto-pick.at${index}:checked ~ .proto-state.at${index}`).join(", ")} { display: block; }
.proto-slide { position: absolute; min-height: 0 !important; padding: 0 !important; border: 0 !important; background: none !important; left: 0; right: 0; bottom: 0; width: 100%; margin: 0; }
`;

// -> { screens: [node of a screen], first: its id, list: [{ id, title }] }
// goalOf(goal, screen) -> address or ""; idOf(id) -> name of the sheet on the page; pictures: Map file -> address; hasHands: a script listens.
export function pageOf(prototype, objects, look) {
  const skin = skinOf(prototype);
  const screens = screensOf(prototype, objects).filter(screen => !screen.hidden);
  const known = new Set(screens.map(screen => screen.id));
  const goalOf = (goal, screen) => (goal === "back" || known.has(goal) ? look.goalOf(goal, screen) : "");
  return { first: firstScreen(prototype, objects)?.id || "", list: screens.map(({ id, text }, index) => ({ id, title: text || `Экран ${index + 1}` })),
    screens: screens.map(screen => screenNode(screen, objects, skin, { ...look, goalOf })), devices: screens.map(deviceOf) };
}

export function filesOf(prototype, objects) {
  const things = screensOf(prototype, objects).flatMap(screen => [screen, ...partsOfScreen(screen, objects)]);
  return [...new Set(things.map(object => object.file).filter(Boolean))];
}

// ---------------------------------------------------------------- a file

export function toHtml(tree) {
  if (typeof tree === "string") {
    return escapeXml(tree);
  }
  if (tree.svg) {
    return tree.svg;
  }
  if (!PAGE_TAGS.includes(tree.tag)) {
    throw new Error(`no such tag: ${tree.tag}`);
  }
  const look = Object.entries(tree.look).map(([name, value]) => ` ${name}="${escapeXml(value)}"`).join("");
  return `<${tree.tag}${look}>${EMPTY.includes(tree.tag) ? "" : `${tree.children.map(toHtml).join("")}</${tree.tag}>`}`;
}

// One file with everything, opened by a double press on any computer. No script, no address, and the page itself forbids both.
export function prototypeHtml(prototype, objects, { pictures = new Map() } = {}) {
  const idOf = id => `s_${id.slice(2)}`;
  const links = linksOf(prototype, objects);
  const first = firstScreen(prototype, objects);
  const goalOf = (goal, screen) => (goal === "back" ? `#${idOf((links.find(link => link.to.id === screen.id)?.from || first).id)}` : `#${idOf(goal)}`);
  const { screens, list } = pageOf(prototype, objects, { pictures, idOf, goalOf });
  const title = prototype.text || "Прототип";
  const start = first ? `body:not(:has(.proto-screen:target)) #${idOf(first.id)}, .proto-screen:target { display: block; }` : "";
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escapeXml(title)}</title>
<style>html, body { margin: 0; height: 100%; background: #14161a; } body { display: grid; place-items: center; }
.proto-screen { display: none; }
${start}${SHOW_CSS}</style></head>
<body>${list.length ? screens.map(toHtml).join("\n") : `<p style="color:#fff;font:18px system-ui">${escapeXml(title)}: экранов пока нет</p>`}</body></html>
`;
}
