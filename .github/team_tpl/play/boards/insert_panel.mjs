// «+» of the toolbar: everything that can be put on a board, in groups, so the toolbar itself stays short.
import { element } from "./dom.mjs";
import { icon } from "./icons.mjs";

function tile({ name, label, run }, close) {
  return element("button", { type: "button", class: "tile", role: "menuitem", "data-menu": name, onclick: () => {
    close();
    run();
  } }, icon(name, 24), element("span", {}, label));
}

// groups: [[title, [{ name, label, run }]]]. Returns the nodes for openMenu; close comes later, when the menu is open.
export function insertPanel(groups, close) {
  return [element("div", { class: "insertpanel" }, groups.filter(([, tiles]) => tiles.length).flatMap(([title, tiles]) => [
    element("h3", {}, title), element("div", { class: "tiles" }, tiles.map(entry => tile(entry, close)))]))];
}
