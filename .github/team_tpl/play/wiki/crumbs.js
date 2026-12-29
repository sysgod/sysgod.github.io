// The path above a page. A pause of the mouse on a step (or a press on the last one) shows what lies beside it: pages and folders of the
// same place, so a neighbour is one press away.
import { icon, make, placeNear } from "./dom.js";
import { pageAddress } from "./render.js";
import { pageSign } from "./signview.js";
import { folderOf, folderTitle, nestOf, parts, state } from "./state.js";

const WAIT_MS = 350;
const LEAVE_MS = 250;
const MOST = 60;
let box = null;
let timer = 0;
let shownFor = null;

function close() {
  clearTimeout(timer);
  box?.remove();
  box = null;
  shownFor = null;
}
const closeSoon = () => {
  clearTimeout(timer);
  timer = setTimeout(close, LEAVE_MS);
};

async function show(anchor, path, fetchFolder) {
  close();
  shownFor = anchor;
  const place = folderOf(path);
  const pages = place ? await fetchFolder(place).catch(() => []) : state.rootPages;
  if (shownFor !== anchor || !anchor.isConnected) {
    return;
  }
  const own = pages.map(page => nestOf(page.path).toLowerCase());
  const folders = state.folders.filter(folder => folderOf(folder.path) === place && folder.path && !own.includes(folder.path.toLowerCase()));
  const same = entry => entry.toLowerCase() === path.toLowerCase();
  box = make("nav", { class: "menu siblings", "aria-label": `Рядом: ${place ? folderTitle(place) : "Студия"}`, onpointerenter: () => clearTimeout(timer),
    onpointerleave: closeSoon },
  folders.slice(0, MOST).map(folder => make("a", { href: `#/folder/${encodeURIComponent(folder.path)}`, onclick: close,
    "aria-current": same(folder.path) ? "page" : null }, icon("folder"), make("span", { text: folder.name }))),
  pages.slice(0, MOST).map(page => make("a", { href: pageAddress(page.path), onclick: close,
    "aria-current": same(page.path) || same(nestOf(page.path)) ? "page" : null }, pageSign(page), make("span", { text: page.title }))));
  if (!box.children.length) {
    box = null;
    return;
  }
  document.body.append(box);
  placeNear(box, anchor);
}

// fetchFolder(path) gives the pages of a folder (side.js).
export function addSiblings(fetchFolder) {
  const stepAt = event => event.target.closest?.("[data-step]");
  parts.crumbs.addEventListener("pointerover", event => {
    const step = stepAt(event);
    if (!step || event.pointerType !== "mouse" || step === shownFor) {
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(() => show(step, step.dataset.step, fetchFolder), WAIT_MS);
  });
  parts.crumbs.addEventListener("pointerout", closeSoon);
  parts.crumbs.addEventListener("click", event => {
    const step = stepAt(event);
    if (step?.tagName === "BUTTON") {
      clearTimeout(timer);
      show(step, step.dataset.step, fetchFolder);
    } else {
      close();
    }
  });
  document.addEventListener("pointerdown", event => box && !box.contains(event.target) && !parts.crumbs.contains(event.target) && close(), true);
  document.addEventListener("keydown", event => event.key === "Escape" && close(), true);
}

// steps: [{ path, title, address }], last: words of the place that is open, lastPath: its path when it is a page or a folder.
export function drawPath(steps, last, lastPath = "") {
  close();
  parts.crumbs.replaceChildren(...steps.flatMap(step => [make("a", { href: step.address, text: step.title, data: { step: step.path } }), make("i", { text: "/" })]),
    lastPath ? make("button", { type: "button", class: "crumb-last", title: "Что рядом", data: { step: lastPath } }, make("span", { text: last }))
      : make("span", { text: last }));
}
