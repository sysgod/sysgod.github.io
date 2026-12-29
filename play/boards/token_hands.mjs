// Hands of the trays: a token is dragged from the tray onto a thing, or pressed on the tray and then on the thing (a phone). What a token
// says
// about its thing is counted by shared/tokens.mjs in the same step, so Ctrl+Z takes both back.
import { createObject, topLayer } from "./shared/objects.mjs";
import { followTokens, hostAt, placeOn, TOKEN_KINDS, tokenOf } from "./shared/tokens.mjs";
import { spotAt } from "./shared/widgets.mjs";
import { askSaved } from "./activity_panel.mjs";
import { element, field, formDialog, openDialog, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { boardPeople } from "./people.mjs";

const PEOPLE_AT_ONCE = 30;
// A tray and a token have the size of what is on them.
const stays = ({ x, y, width, height }) => ({ x, y, width, height });

function putToken(tools, token, [x, y]) {
  if (!tools.store.canEdit) {
    return;
  }
  const { objects } = tools.store;
  const host = hostAt([x, y], objects);
  // A dot lies where it was put; a number and a face stand on the edge, so that the words of the thing stay readable.
  const place = host && token.token !== "dot" ? placeOn(host, token, objects) : { x: Math.round(x - token.width / 2),
    y: Math.round(y - token.height / 2) };
  const object = createObject("token", { ...token, ...place, z: topLayer(objects.values()) + 1, ...(host ? { pinnedTo: host.id } : {}) });
  tools.place(object);
  tools.emit("hint", { text: host ? "Фишка едет вместе с этим объектом" : "Фишка лежит отдельно: перетащите её на стикер или карточку" });
}

const tokenFrom = (tray, spot) => ({ ...tokenOf(tray.tray || "dot", spot.value), ...(tray.trayLimit ? { source: tray.id } : {}) });
const spent = ({ store }, tray) => [...store.objects.values()].filter(object => object.type === "token" && object.source === tray.id
  && (object.author ?? store.me.id) === store.me.id).length;

function hasRoom(tools, tray) {
  if (!tray.trayLimit || spent(tools, tray) < tray.trayLimit) {
    return true;
  }
  toast(`Все ваши точки уже на доске: ${tray.trayLimit}. Передвиньте одну или уберите`);
  return false;
}

function chipAt(tools, object, world) {
  const spot = spotAt(object, ...world, tools.store.objects);
  return spot?.kind === "chip" ? spot : null;
}

export const tokenTool = {
  label: "Фишка", place: "hidden", words: "Нажмите на стикер или карточку",
  begin: tools => {
    const put = ({ world }) => {
      putToken(tools, tools.options.token, world);
      tools.setTool("select");
    };
    return { click: put, finish: put };
  },
};

async function peopleForm(screen, tray) {
  const people = await boardPeople(screen);
  const now = new Set((tray.trayValues || []).map(value => value.split("|")[0]));
  const boxes = people.map(({ id, name }) => element("label", { class: "settingrow" }, element("input", { type: "checkbox",
    "data-person": id,
    checked: now.has(id), value: `${id}|${name}` }), element("span", {}, name)));
  formDialog("Кто на наборе", [element("div", { class: "peoplepick" }, boxes)], "Готово", () => {
    const chosen = boxes.map(box => box.querySelector("input")).filter(input => input.checked).map(input => input.value.slice(0, 120));
    if (!chosen.length) {
      throw new Error("Выберите хотя бы одного человека");
    }
    screen.tools.editInside(screen.store.objects.get(tray.id) || tray, { trayValues: chosen.slice(0, 60) });
  });
}

function valuesForm(tools, tray) {
  const lines = element("textarea", { name: "lines", rows: 8 });
  lines.value = (tray.trayValues || []).join("\n");
  formDialog("Значения набора", [field("По одному в строке", lines)], "Готово", ({ lines: text }) => {
    const values = text.split("\n").map(line => line.trim().slice(0, 20)).filter(Boolean).slice(0, 60);
    if (!values.length) {
      throw new Error("Нужно хотя бы одно значение");
    }
    tools.editInside(tools.store.objects.get(tray.id) || tray, { trayValues: values });
  });
}

function limitForm(tools, tray) {
  formDialog("Сколько точек у каждого", [field("Точек, 0 = без счёта", element("input", { name: "limit", type: "number", min: 0, max: 50,
    value: tray.trayLimit || 0, required: true }))], "Готово", ({ limit }) => {
    tools.editInside(tools.store.objects.get(tray.id) || tray, { trayLimit: Number(limit) || null });
  });
}

export async function addTray(screen, kind) {
  const values = kind === "person" ? (await boardPeople(screen)).slice(0, PEOPLE_AT_ONCE).map(({ id, name }) => `${id}|${name}`.slice(0,
    120))
    : TOKEN_KINDS[kind].values;
  screen.tools.addWidget("tray", { tray: kind, trayValues: values });
}

export const trayHands = {
  tap(tools, object, world) {
    const spot = chipAt(tools, object, world);
    if (spot && tools.store.canEdit && hasRoom(tools, object)) {
      tools.options.token = tokenFrom(object, spot);
      tools.setTool("token");
      tools.emit("hint", { text: `Выбрано: ${spot.value.split("|").at(-1)}. Нажмите на стикер или карточку` });
    }
    return true;
  },
  type: () => true,
  begin(tools, object, start) {
    const spot = chipAt(tools, object, start.world);
    if (!spot) {
      return null;
    }
    const token = tokenFrom(object, spot);
    const clear = () => {
      tools.dropMark = null;
      tools.target = null;
      tools.view.invalidate();
    };
    return {
      move: ({ world: [x, y] }) => {
        tools.dropMark = { ghost: { x: x - token.width / 2, y: y - token.height / 2, width: token.width, height: token.height },
          line: null };
        tools.target = hostAt([x, y], tools.store.objects);
        tools.view.invalidate();
      },
      finish: ({ world }) => {
        clear();
        hasRoom(tools, object) && putToken(tools, token, world);
      },
      click: point => tools.tap(point, start),
      cancel: clear,
    };
  },
  cursor: (tools, object, world) => (chipAt(tools, object, world) ? "grab" : "move"),
  size: stays,
  buttons(bar, object) {
    const { tools, screen } = bar;
    const values = () => bar.button("edit", "Значения", () => valuesForm(tools, object), { "data-action": "tray-values" });
    return [{ person: () => bar.button("people", "Кто на наборе", () => peopleForm(screen, object), { "data-action": "tray-people" }),
      points: values,
      dot: () => bar.button("numbers", "Сколько точек у каждого", () => limitForm(tools, object), { "data-action": "tray-limit" }),
        size: values,
    }[object.tray || "dot"]()];
  },
};

export const tokenHands = { type: () => true, tap: () => true, size: stays };

// Joins the tokens to every edit of this page; a person put on a card of the tracker is told to the tracker.
export function keepTokens(screen) {
  const { store } = screen;
  store.companions.push((changes, objects) => {
    const more = followTokens(changes, objects);
    for (const { id, set } of more.filter(change => change.set.pinnedTo)) {
      const token = { ...objects.get(id), ...changes.find(change => change.id === id)?.set };
      const host = objects.get(set.pinnedTo);
      if (token.token === "person" && host?.type === "card" && host.code) {
        askSaved(screen, "card_person", { object: host.id, person: token.tokenPerson }).then(() => {
          screen.facts?.known.delete(`card:${host.code}`);
          screen.facts?.refresh();
          toast(`В трекере ${host.code} делает ${token.text}`);
        }, error => toast(`Трекер не записал: ${error.message}`, { isBad: true }));
      }
    }
    return more;
  });
}

export const tokensOf = ({ store }, host) => [...store.objects.values()].filter(object => object.type === "token"
  && object.pinnedTo === host.id);

// Who and what lies on a thing, in words, with a way to take it off: a small dot is hard to press on a phone.
export function openTokens(screen, host) {
  const list = element("ul", { class: "rows" });
  const show = () => list.replaceChildren(...tokensOf(screen, host).map(token => element("li", {}, element("span", { class: "row" },
    element("b", {},
    token.text || "Точка"), element("span", { class: "muted" }, token.authorName || "")), element("button", { type: "button", class: "tool",
    "aria-label": "Снять", title: "Снять", "data-token": token.id, onclick: () => {
      screen.store.edit([{ id: token.id, set: { deleted: true } }]);
      show();
    } }, icon("trash", 18)))));
  show();
  openDialog("Фишки на объекте", list);
}
