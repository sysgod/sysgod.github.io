// Boards in the card of a record: attach one, make a new one, see its picture. The tie is a link of the record; the picture comes from the
// service of the boards with the sign-in of whoever looks, so a closed board shows nothing here either.
import { attempt, api, canEdit, state, token } from "tracker/api";
import { ask } from "tracker/dialogs";
import { changed } from "tracker/hooks";
import { html, icon, toast } from "tracker/base";

const BOARD = /\/boards\/(?:index\.html)?#\/(b_[0-9a-f]{12})/;
const LIVE_PAGE = "https://sysgod.github.io/play/boards/";
const PICTURE_MS = 60000;
const pictures = new Map();
let service = null;

const boardIn = url => String(url || "").match(BOARD)?.[1] || "";
const pageAddress = id => `${location.protocol === "https:" ? new URL(state.config.boards, location.href).href : LIVE_PAGE}#/${id}`;

async function boards(operation, given = {}) {
  if (!service) {
    const answer = await fetch(new URL("config.json", new URL(state.config.boards, location.href)));
    service = (await answer.json()).api;
  }
  const answer = await fetch(`${service}/v1/${operation}`, { method: "POST", body: JSON.stringify(given),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token.get()}` } });
  const body = await answer.json();
  if (!answer.ok) {
    throw new Error(body.error || "Доски не отвечают");
  }
  return body;
}

export function cardBoards({ item, links = [] }) {
  if (!state.config.boards) {
    return "";
  }
  const known = links.map(link => ({ ...link, board: boardIn(link.url) })).filter(link => link.board);
  if (!known.length && !canEdit()) {
    return "";
  }
  return html`<section class="ls-boards"><h3>Доски</h3>${known.map(link => html`<figure class="ls-board" data-board="${link.board}">
    <a href="${state.config.boards}#/${link.board}" target="_blank" rel="noopener">${link.title}</a>
    ${canEdit() ? html`<button type="button" class="icon ghost" data-card="board-off" data-code="${item.code}" data-id="${link.id}"
      aria-label="Открепить доску ${link.title}">${icon("close", 16)}</button>` : ""}<div class="ls-boardface muted">Смотрю…</div></figure>`)}
    ${canEdit() ? html`<div class="actions"><button type="button" class="ghost" data-card="board-pick" data-code="${item.code}">
      ${icon("link", 16)} Прикрепить доску</button>
      <button type="button" class="ghost" data-card="board-new" data-code="${item.code}" data-title="${item.title}"
      data-project="${item.project || ""}">${icon("plus", 16)} Новая доска</button></div>` : ""}
  </section>`;
}

async function pictureOf(board) {
  const known = pictures.get(board);
  if (known && Date.now() - known.time < PICTURE_MS) {
    return known;
  }
  // As a picture the drawing runs no code, whatever is written in it.
  const fresh = await boards("picture",
    { board }).then(({ svg }) => ({ address: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` }),
    error => ({ problem: error.message.startsWith("Нет доски") ? "Эта доска вам не открыта" : error.message }));
  pictures.set(board, { ...fresh, time: Date.now() });
  return pictures.get(board);
}

export function fillBoards(layer) {
  for (const figure of layer.querySelectorAll(".ls-board:not([data-filled])")) {
    figure.dataset.filled = "1";
    pictureOf(figure.dataset.board).then(({ address, problem }) => {
      const face = figure.querySelector(".ls-boardface");
      if (problem) {
        face.textContent = problem;
        return;
      }
      face.replaceChildren(Object.assign(document.createElement("img"), { src: address, alt: "Картинка доски", loading: "lazy" }));
    });
  }
}

const attach = (code, { id, title }) => api("item_link_add", { code, url: pageAddress(id), title });

export const BOARD_CARD = {
  "board-pick": ({ code }) => attempt(async () => {
    const { boards: known } = await boards("boards");
    if (!known.length) {
      toast("Досок ещё нет. Нажмите «Новая доска»");
      return;
    }
    const values = await ask({ title: "Прикрепить доску", button: "Прикрепить", fields: [{ name: "board", title: "Доска",
      options: known.slice(0, 300).map(({ id, title }) => [id, title]) }] });
    if (values?.board) {
      await attach(code, known.find(({ id }) => id === values.board));
      changed();
    }
  }),
  "board-new": ({ code, title, project }) => attempt(async () => {
    const values = await ask({ title: "Новая доска", button: "Создать", fields: [{ name: "title", title: "Название",
      value: `${code}. ${title}`.slice(0, 100),
      required: true }] });
    if (values?.title) {
      await attach(code, await boards("board_create", { title: values.title, ...(project ? { project } : {}) }));
      changed();
    }
  }),
  "board-off": ({ code, id }) => attempt(async () => {
    await api("item_link_remove", { code, id: Number(id) });
    changed();
    toast("Доска откреплена, сама она осталась");
  }),
};
