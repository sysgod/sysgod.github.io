// The list of the stories: of this board and all of mine; what can be done with one.
import { call, readPicture } from "./api.mjs";
import { confirmDialog, element, field, formDialog, iconButton, openDialog, openMenu, saveFile, timeAgo, toast } from "./dom.mjs";
import { button, choose, guarded } from "./page_parts.mjs";
import { icon } from "./icons.mjs";
import { clock } from "./voice_note.mjs";

const FACE = { voice: "mic", camera: "camera", screen: "screencast" };
const here = () => `${location.origin}${location.pathname}`;
export const storyLink = (board, story) => `${here()}#/${board}/story/${story}`;
const extensionOf = type => ({ "audio/webm": "webm", "video/webm": "webm", "audio/mp4": "m4a", "video/mp4": "mp4",
  "audio/ogg": "ogg" }[type] || "webm");

async function openViewers(board, story) {
  const { viewers, title, shown_seconds: seconds } = await call("story", { board, story });
  openDialog(`Кто посмотрел: ${title}`, viewers.length ? element("ul", { class: "rows", "data-part": "viewers" },
    viewers.map(person => element("li", {},
    element("div", { class: "row" }, element("b", {}, person.name), element("span", { class: "muted" },
      `до ${clock(person.seconds)} из ${clock(seconds)}, ${timeAgo(person.seen)}${person.times > 1 ? `, раз: ${person.times}` : ""}`)))))
    : element("p", { class: "empty" }, "Пока никто, кроме автора"));
}

function rename(screen, story, done = () => {}) {
  formDialog("Рассказ", [field("Название", element("input", { name: "title", maxlength: 200, value: story.title ?? story.text ?? "",
    required: true })),
    field("О чём", element("input", { name: "note", maxlength: 300, value: story.note ?? story.storyNote ?? "" }))], "Сохранить",
  ({ title, note }) => {
    screen.store.edit([{ id: story.id, set: { text: title, storyNote: note || null } }]);
    done();
  });
}

const copy = (text, words) => navigator.clipboard.writeText(text).then(() => toast(words))
  .catch(error => toast(error.message, { isBad: true }));

function embed(screen, story) {
  formDialog("Рассказ на другой странице", [element("p", { class: "muted" }, "Там будет видна и сама доска: рассказ идёт по ней."),
    field("Где это", element("input", { name: "name", maxlength: 60, required: true, placeholder: "например: страница для издателя" })),
    field("Адрес сайта", element("input", { name: "site", maxlength: 120, placeholder: "studio.com, на других не покажется" }))],
      "Создать код",
  async ({ name, site }) => {
    const { key, state } = await call("embed_make", { board: screen.boardId, name, site });
    const code = `<iframe src="${here()}#/embed/${key}/story/${story.id}" width="800" height="520" style="border:0" allow="autoplay; `
      + `fullscreen"></iframe>`;
    openDialog("Код для страницы", [element("textarea", { rows: 4, readonly: true, "data-part": "story-code" }, code),
      state === "waits" ? element("p", { class: "muted" }, "Рассказ покажется, когда администратор разрешит это место.") : null,
      element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "copy-code",
        onclick: () => copy(code, "Код скопирован") }, "Скопировать"))].filter(Boolean));
  });
}

// more: { onCut, onGone } when the story is being played.
export function storyMenu(screen, story, { onCut = null, onGone = () => {} } = {}) {
  const { store } = screen;
  const mayChange = store.canEdit;
  return [
    { name: "story-link", icon: "link", label: "Ссылка на рассказ", run: () => copy(storyLink(screen.boardId, story.id),
      "Ссылка скопирована") },
    store.me.level === "manage" ? { name: "story-embed", icon: "code", label: "На другую страницу", run: () => embed(screen, story) }
      : null,
    { name: "story-viewers", icon: "eye", label: "Кто посмотрел", run: guarded(() => openViewers(screen.boardId, story.id)) },
    mayChange && onCut ? { name: "story-cut", icon: "scissors", label: "Вырезать лишнее", run: onCut } : null,
    mayChange ? { name: "story-rename", icon: "edit", label: "Название и о чём", run: () => rename(screen, story) } : null,
    store.may.export === false ? null : { name: "story-file", icon: "export", label: "Скачать запись", run: guarded(async () => {
      const blob = await readPicture(story.file);
      saveFile(`${(story.title || story.text || "рассказ").replace(/[\\/:*?"<>|]/g, " ")}.${extensionOf(blob.type)}`, blob);
      (story.cuts?.length) && toast("В файле запись целиком, вместе с вырезанными местами");
    }) },
    mayChange ? { name: "story-remove", icon: "trash", isBad: true, label: "Удалить", run: () => confirmDialog("Удалить рассказ?",
      "Его можно вернуть из корзины доски.", "Удалить", () => {
        store.edit([{ id: story.id, set: { deleted: true } }]);
        onGone();
      }) } : null,
  ];
}

const storyRow = (screen, story, { isMine }) => {
  const isHere = !isMine || story.board === screen.boardId;
  const open = () => {
    if (isHere) {
      screen.side.close();
      screen.talktrack.play(screen.store.objects.get(story.id));
    } else {
      location.hash = `#/${story.board}/story/${story.id}`;
    }
  };
  return element("li", { "data-story": story.id }, icon(FACE[story.kind], 18),
    element("button", { type: "button", class: "row", onclick: open },
    element("b", {}, story.title), story.note ? element("span", {}, story.note) : null, element("span", { class: "muted" },
      [isMine ? story.board_title : story.author_name, clock(story.shown_seconds), story.created ? timeAgo(story.created) : "",
        isMine ? "" : `посмотрели: ${story.viewers}`].filter(Boolean).join(" · "))),
  isHere && screen.store.objects.has(story.id) ? iconButton("more", "Что сделать", event => openMenu(event.currentTarget, storyMenu(screen,
    screen.store.objects.get(story.id))), { "data-action": "story-menu" }) : null);
};

// The stories as this page knows them now: another title, another cut, one more or one less.
export const storiesNow = store => [...store.objects.values()].filter(object => object.type === "media"
  && (object.track?.length || object.story));

// Titles come from the open board: a word that was just changed is not on the server yet. The server adds who watched.
function hereNow(store, stories) {
  const known = new Map(stories.map(story => [story.id, story]));
  return storiesNow(store).sort((first, second) => (second.created || Infinity) - (first.created || Infinity)).map(object => ({
    kind: object.story || "voice", author_name: object.authorName || "", viewers: 0, created: object.created, ...known.get(object.id),
    id: object.id, title: object.text || "Рассказ", note: object.storyNote || "",
    shown_seconds: Math.max(0, (object.seconds || 0) - (object.cuts || []).reduce((sum, [from, to]) => sum + to - from, 0) / 10) }));
}

export async function storiesPanel(side) {
  const { screen } = side;
  const isMine = side.showsMine === true;
  const answer = isMine ? await call("stories_mine", {}) : await call("stories", { board: screen.boardId });
  const stories = isMine ? answer.stories : hereNow(screen.store, answer.stories);
  const which = choose([["here", "Этой доски"], ["mine", "Все мои, со всех досок"]], isMine ? "mine" : "here", value => {
    side.showsMine = value === "mine";
    document.activeElement?.blur?.();
    side.fill();
  }, { "aria-label": "Какие рассказы", "data-action": "stories-which" });
  return [which, stories.length ? element("ul", { class: "rows storyrows" }, stories.map(story => storyRow(screen, story, { isMine })))
    : element("p", { class: "empty" }, "Рассказов нет. Запишите свой: «+», «Рассказ голосом»."),
  screen.store.canEdit ? element("div", { class: "actions" }, button("Записать", "story-new",
    node => openMenu(node, recordChoices(screen)))) : null]
    .filter(Boolean);
}

export const recordChoices = screen => [
  { name: "mic", icon: "mic", label: "Голос над доской", run: () => screen.talktrack.record() },
  { name: "story_camera", icon: "camera", label: "Голос и камера над доской", run: () => screen.talktrack.record({ kind: "camera" }) },
  { name: "story_screen", icon: "screencast", label: "Вкладка, окно или весь экран",
    run: () => screen.talktrack.record({ kind: "screen" }) },
];
