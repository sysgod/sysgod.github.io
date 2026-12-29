// The side panel with free pictures and GIFs: a press puts one on the board with the name of its author. The search goes to the catalogue
// through the service; the small pictures come from the catalogue itself, without a word about this page.
import { call } from "./api.mjs";
import { element, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";

const KINDS = [["any", "Всё"], ["photo", "Фото"], ["drawing", "Рисунки"], ["gif", "GIF"]];
const state = { kind: "any", words: "" };
const creditOf = ({ title, author, licence }) => [title && `«${title}»`, author, licence].filter(Boolean).join(", ").slice(0, 300);

export function openPictures(screen, kind = state.kind) {
  state.kind = kind;
  screen.side.open("pictures");
}

export function picturesPanel(side) {
  const { screen } = side;
  const list = element("div", { class: "findlist" });
  const about = element("p", { class: "muted" });
  let asked = 0;
  const put = async (sources, button) => {
    button.disabled = true;
    try {
      await screen.addPictures(sources);
    } finally {
      button.disabled = false;
    }
  };
  const face = found => {
    const button = element("button", { type: "button", class: "found", title: creditOf(found),
      "aria-label": `Поставить: ${creditOf(found)}`, "data-found": found.url || found.file,
      onclick: () => (found.file ? putOwn(found, button) : put([{ url: found.url, page: found.page, spare: found.thumb,
        credit: creditOf(found) }], button)) });
    if (found.file) {
      screen.view.pictureOf(found.file);
      button.append(element("span", { class: "foundface" }, icon("picture", 28)));
      paintOwn(found.file, button.firstChild);
    } else {
      button.append(element("img", { src: found.thumb, alt: "", loading: "lazy", referrerpolicy: "no-referrer",
        onerror: event => event.target.replaceWith(
        element("span", { class: "foundface" }, icon("picture", 28))) }));
    }
    button.append(element("small", {}, found.author || found.title || found.board || ""));
    return button;
  };
  // A GIF of ours is on the service already: the same file, no second upload.
  const putOwn = ({ file, title }) => {
    const { image } = screen.view.pictures.get(file) || {};
    screen.tools.addPictures([{ file, name: title, width: image?.width || 320, height: image?.height || 240 }]);
  };
  const paintOwn = (file, place) => {
    const image = screen.view.pictureOf(file);
    if (image) {
      const canvas = element("canvas", { width: image.width, height: image.height });
      canvas.getContext("2d").drawImage(image, 0, 0);
      place.replaceChildren(canvas);
    } else if (list.isConnected || !asked) {
      setTimeout(() => list.isConnected && paintOwn(file, place), 400);
    }
  };
  const showOwn = async () => {
    const number = ++asked;
    const { pictures } = await call("own_gifs").catch(() => ({ pictures: [] }));
    if (number === asked) {
      about.textContent = pictures.length ? "GIF с ваших досок. Напишите слово, чтобы искать в каталоге" : "Напишите слово, чтобы искать в каталоге";
      list.replaceChildren(...pictures.map(face));
    }
  };
  const search = async (page = 1) => {
    if (state.words.trim().length < 2) {
      about.textContent = "Напишите, что искать. По-английски находит больше";
      list.replaceChildren();
      state.kind === "gif" && showOwn();
      return;
    }
    const number = ++asked;
    about.textContent = "Ищу…";
    page === 1 && list.replaceChildren();
    list.querySelector("[data-action=more-found]")?.remove();
    try {
      const { pictures, pages } = await call("picture_search", { words: state.words, kind: state.kind, page });
      if (number !== asked) {
        return;
      }
      about.textContent = pictures.length || page > 1
        ? "Каталог Openverse, открытые лицензии. Автор подписан под картинкой" : "Ничего не нашлось. Попробуйте по-английски";
      list.append(...pictures.map(face));
      page < pages && list.append(element("button",
        { type: "button", class: "ghost", "data-action": "more-found", onclick: () => search(page + 1) }, "Ещё"));
    } catch (error) {
      about.textContent = "";
      toast(error.message, { isBad: true });
    }
  };
  const input = element("input", { type: "search", value: state.words, placeholder: "Лес, office, dragon", "aria-label": "Найти картинку",
    enterkeyhint: "search" });
  const form = element("form", { class: "searchrow", onsubmit: event => {
    event.preventDefault();
    state.words = input.value;
    search();
  } }, input, element("button", { type: "submit", class: "primary", "data-action": "find-pictures" }, "Найти"));
  const kinds = element("div", { class: "segments" }, KINDS.map(([kind, label]) => element("button", { type: "button", "data-kind": kind,
    "aria-pressed": String(state.kind === kind), onclick: event => {
      state.kind = kind;
      state.words = input.value;
      [...kinds.children].forEach(button => button.setAttribute("aria-pressed", String(button === event.currentTarget)));
      search();
    } }, label)));
  setTimeout(() => {
    input.focus({ preventScroll: true });
    search();
  });
  return [form, kinds, about, list];
}
