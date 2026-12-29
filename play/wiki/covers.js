// The cover of a page: a colour, two colours that flow into each other, a picture of a museum, a picture by its address or from the device;
// which part of it is seen is moved with the mouse, a finger or the arrows.
import { call } from "./api.js";
import { button, make, openDialog, toast } from "./dom.js";
import { chooseFiles, line } from "./asks.js";
import { COLOURS } from "./markdown.js";
import { pictureOf } from "./render.js";
import { MIXES } from "./signs.js";
import { problemText } from "./state.js";

const NAMES = { gray: "Серая", brown: "Коричневая", orange: "Оранжевая", yellow: "Жёлтая", green: "Зелёная", blue: "Синяя",
  purple: "Фиолетовая", pink: "Розовая", red: "Красная" };
const MUSEUM_THEMES = { landscape: "Пейзажи", sea: "Море", flowers: "Цветы", japanese: "Япония", city: "Города", pattern: "Узоры" };
const STEP = 5;

// A name of a colour or a pair of colours -> the class that paints it; "" for a picture.
export const coverClass = cover => (COLOURS.includes(cover) ? `back-${cover}`
  : cover.startsWith("mix:") && Object.hasOwn(MIXES, cover.slice(4)) ? `mix-${cover.slice(4)}` : "");

// options: { cover, upload(file) -> target, path, images, onPick(cover) }
// isPlain: colours only, where there is no page to keep a picture beside.
export function pickCover({ cover, upload, path, images, onPick, isPlain = false }) {
  const pick = value => {
    opened.close();
    onPick(value);
  };
  const run = async work => {
    try {
      await work();
    } catch (error) {
      toast(problemText(error));
    }
  };
  const tile = (value, name) => make("button", { type: "button", class: "cover-tile", "aria-pressed": String(cover === value),
    data: { cover: value }, onclick: () => pick(value) }, make("i", { class: coverClass(value) }), make("span", { text: name }));
  const address = make("input", { type: "url", placeholder: "https://…", "aria-label": "Адрес картинки" });
  const shown = make("div", { class: "cover-tiles museum" });
  const query = make("input", { type: "search", placeholder: "По-английски: sea, garden, night", "aria-label": "Искать картину" });
  let number = 0;
  async function showMuseum(words) {
    const mine = ++number;
    shown.replaceChildren(make("p", { class: "soft", text: "Спрашиваю музей…" }));
    let children;
    try {
      const { pictures } = await call("museum", { query: words });
      children = pictures.map(picture => {
        const image = make("img", { alt: picture.title });
        image.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(picture.small), letter => letter.charCodeAt(0))], { type: "image/jpeg" }));
        return make("button", { type: "button", class: "cover-tile", title: `${picture.title}. ${picture.author}`, data: { museum: picture.id },
          onclick: () => run(async () => {
            toast("Кладу картину рядом со страницей…");
            const saved = await call("museum_take", { path, id: picture.id, title: picture.title });
            images[saved.path.toLowerCase()] = saved.id;
            pick(saved.target);
          }) }, image, make("span", { text: picture.title }));
      });
    } catch (error) {
      children = [make("p", { class: "problem", text: problemText(error) })];
    }
    if (mine === number) {
      shown.replaceChildren(...(children.length ? children : [make("p", { class: "soft", text: "Таких картин нет, попробуйте другое слово" })]));
    }
  }
  const museum = make("details", { class: "more-settings", data: { role: "museum" }, ontoggle: () => museum.open && !shown.children.length && showMuseum("landscape") },
    make("summary", { text: "Картины музея" }), make("div", { class: "actions chips" }, Object.entries(MUSEUM_THEMES).map(([words, name]) =>
      button(name, () => showMuseum(words), { class: "quiet small" }))),
    make("form", { class: "inline-form", onsubmit: event => {
      event.preventDefault();
      showMuseum(query.value.trim());
    } }, query, make("button", { type: "submit", class: "quiet", text: "Найти" })), shown,
    make("p", { class: "soft", text: "Art Institute of Chicago, работы без авторских прав" }));
  const opened = openDialog("Обложка", make("div", { class: "dialog-body cover-box" },
    make("div", { class: "actions" }, isPlain ? null : button("Своя картинка", () => chooseFiles("image/*", false, ([file]) => run(async () => pick(await upload(file)))),
      { class: "quiet", icon: "image", data: { role: "cover-upload" } }),
    button("Случайная", () => {
      const all = [...COLOURS, ...Object.keys(MIXES).map(name => `mix:${name}`)].filter(name => name !== cover);
      pick(all[Math.floor(Math.random() * all.length)]);
    }, { class: "quiet", icon: "sync" }),
    cover ? button("Убрать обложку", () => pick(""), { class: "quiet", icon: "close", data: { role: "cover-clear" } }) : null),
    make("h3", { text: "Цвета" }), make("div", { class: "cover-tiles" }, COLOURS.map(name => tile(name, NAMES[name]))),
    make("h3", { text: "Переходы" }), make("div", { class: "cover-tiles" }, Object.entries(MIXES).map(([name, label]) => tile(`mix:${name}`, label))),
    isPlain ? null : make("form", { onsubmit: event => {
      event.preventDefault();
      run(async () => {
        const saved = await call("file_from_web", { path, url: address.value.trim() });
        images[saved.path.toLowerCase()] = saved.id;
        pick(saved.target || saved.markdown.match(/\]\(<?([^)>]+)/)[1]);
      });
    } }, line("Картинка по адресу", make("div", { class: "inline-form" }, address, make("button", { type: "submit", class: "quiet", text: "Взять" })),
      "Она скачается и ляжет рядом со страницей")), isPlain ? null : museum), { wide: true });
}

// The cover itself. onMove(percent) is given only to somebody who may change the page.
export function drawCover({ cover, cover_y: seenPart }, context, { onChange, onMove } = {}) {
  const painted = coverClass(cover);
  const image = painted ? null : pictureOf(cover, "", context);
  let part = Number(seenPart ?? 50);
  const place = () => {
    if (image?.tagName === "IMG") {
      image.style.objectPosition = `50% ${part}%`;
    }
  };
  place();
  const box = make("div", { class: `page-cover ${painted}` }, image);
  if (!onChange) {
    return box;
  }
  const move = () => {
    const before = part;
    const finish = isKept => {
      box.classList.remove("is-moving");
      box.removeAttribute("tabindex");
      part = isKept ? part : before;
      place();
      tools.replaceChildren(...plainTools());
      if (isKept) {
        onMove(Math.round(part));
      }
    };
    const shift = by => {
      part = Math.min(100, Math.max(0, part + by));
      place();
    };
    box.classList.add("is-moving");
    box.tabIndex = 0;
    box.onkeydown = event => {
      const step = { ArrowUp: -STEP, ArrowDown: STEP }[event.key];
      if (step && box.classList.contains("is-moving")) {
        event.preventDefault();
        shift(step);
      }
    };
    box.onpointerdown = event => {
      if (!box.classList.contains("is-moving") || event.target.closest("button")) {
        return;
      }
      event.preventDefault();
      box.setPointerCapture(event.pointerId);
      let last = event.clientY;
      box.onpointermove = step => {
        shift((last - step.clientY) / box.clientHeight * 100);
        last = step.clientY;
      };
      box.onpointerup = () => {
        box.onpointermove = null;
      };
    };
    tools.replaceChildren(make("span", { class: "soft", text: "Тяните картинку вверх или вниз" }),
      button("Готово", () => finish(true), { class: "primary small", data: { role: "cover-keep" } }),
      button("Отмена", () => finish(false), { class: "quiet small" }));
    box.focus();
  };
  const plainTools = () => [button("Обложка", onChange, { class: "quiet small", data: { role: "cover" } }),
    image?.tagName === "IMG" ? button("Сдвинуть", move, { class: "quiet small", icon: "move", data: { role: "cover-move" } }) : null].filter(Boolean);
  const tools = make("div", { class: "cover-tools" }, plainTools());
  box.append(tools);
  return box;
}
