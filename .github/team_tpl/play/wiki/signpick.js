// The window where a sign is chosen: emoji by Russian and English words with the last ones and the colour of skin, drawn signs in a colour,
// the emoji of the studio, a picture from the device, a sign at random. Every place that asks for an emoji opens this window.
import { call } from "./api.js";
import { button, confirmDialog, iconButton, make, openDialog, toast } from "./dom.js";
import { findEmoji } from "./emoji.js";
import { mayHaveTone, TONE_NAMES, TONE_SIGNS, withTone } from "./emojimore.js";
import { COLOURS } from "./markdown.js";
import { setOwn, settings, setStudio } from "./settings.js";
import { PLAIN_SIGNS, SIGN_SET } from "./signset.js";
import { drawnSign, loadOwnEmoji, ownEmoji, ownEmojiPicture } from "./signview.js";
import { isPhone, problemText, state } from "./state.js";
import { shrinkImage, toBase64 } from "./transfer.js";

const MOST_RECENT = 24;
const SHOWN = 240;
const EMOJI_DOTS = 128;
export const COLOUR_NAMES = { gray: "Серый", brown: "Коричневый", orange: "Оранжевый", yellow: "Жёлтый", green: "Зелёный", blue: "Синий",
  purple: "Фиолетовый", pink: "Розовый", red: "Красный" };
const DRAWN_WORDS = { ...Object.fromEntries(Object.entries(SIGN_SET).map(([name, [words]]) => [name, words])), ...PLAIN_SIGNS };
const plain = text => text.toLowerCase().replace(/ё/g, "е");
const fits = (words, typed) => plain(typed).split(/\s+/).filter(Boolean).every(part => plain(words).split(" ").some(word => word.startsWith(part)));
const oneOf = list => list[Math.floor(Math.random() * list.length)];

function noteRecent(sign) {
  setOwn({ emoji_recent: [sign, ...(settings.own.emoji_recent || []).filter(known => known !== sign)].slice(0, MOST_RECENT) }).catch(() => {});
}

// A small square picture out of any picture: 128 dots are enough for a sign on a sharp screen.
async function squarePicture(file) {
  if (file.type === "image/gif") {
    return { type: file.type, data: await toBase64(file) };
  }
  const { bytes, type } = await shrinkImage(file, EMOJI_DOTS);
  return { type, data: await toBase64(new Blob([bytes])) };
}

const mayAdd = () => state.me?.role === "owner" || settings.studio.emoji_makers !== "owner";
const mayChange = entry => state.me?.role === "owner" || (mayAdd() && entry.person === state.me?.person);

// options: canClear: «Убрать»; upload(file) -> a path beside the page, only for the sign of a page; onlyEmoji: no drawn signs.
export function pickSign(onPick, { canClear = false, upload = null, onlyEmoji = false, title = onlyEmoji ? "Эмодзи" : "Значок" } = {}) {
  document.querySelector(".emoji-box")?.remove();
  const field = make("input", { type: "search", placeholder: "Найти: ракета, bug, идея", "aria-label": "Найти эмодзи" });
  const list = make("div", { class: "emoji-list" });
  const tools = make("div", { class: "sign-tools" });
  const tabs = make("div", { class: "sign-tabs", role: "tablist" });
  let tab = "emoji";
  let colour = "";
  const choose = sign => {
    opened.close();
    onPick(sign);
  };
  const chooseEmoji = sign => {
    noteRecent(sign);
    choose(sign);
  };
  const emojiButton = (sign, words) => make("button", { type: "button", text: sign, title: words, onclick: () => chooseEmoji(sign) });
  const ownButton = entry => make("button", { type: "button", title: `:${entry.name}:`, "aria-label": entry.name, data: { own: entry.name },
    onclick: () => chooseEmoji(`:${entry.name}:`) }, ownEmojiPicture(entry.name));

  function showEmoji(typed) {
    const tone = settings.own.emoji_tone || 0;
    const recent = typed ? [] : (settings.own.emoji_recent || []);
    const recentButtons = recent.map(sign => (sign.startsWith(":")
      ? (ownEmoji.byName.has(sign.slice(1, -1)) ? ownButton(ownEmoji.byName.get(sign.slice(1, -1))) : null) : emojiButton(sign, "Недавний"))).filter(Boolean);
    const own = typed ? ownEmoji.list.filter(entry => fits(`${entry.name} ${entry.former.join(" ")} ${entry.words}`, typed)) : [];
    const found = findEmoji(typed).slice(0, SHOWN).map(({ sign, words }) =>
      emojiButton(mayHaveTone(sign) ? withTone(sign, tone) : sign, words[0]));
    list.replaceChildren(...(recentButtons.length ? [make("h3", { text: "Недавние" }), make("div", { class: "emoji-row", data: { role: "recent" } }, recentButtons),
      make("h3", { text: "Все" })] : []), ...own.map(ownButton), ...found);
    if (!own.length && !found.length) {
      list.append(make("p", { class: "soft", text: "Такого эмодзи нет. Попробуйте другое слово" }));
    }
    tools.replaceChildren(make("div", { class: "tone-row", role: "group", "aria-label": "Цвет кожи" }, TONE_SIGNS.map((sign, index) =>
      make("button", { type: "button", text: sign, title: TONE_NAMES[index], "aria-label": `Цвет кожи: ${TONE_NAMES[index]}`,
        "aria-pressed": String(index === tone), data: { tone: index }, onclick: () => {
          setOwn({ emoji_tone: index }).catch(error => toast(problemText(error)));
          show();
        } }))));
  }

  function showDrawn(typed) {
    list.replaceChildren(...Object.entries(DRAWN_WORDS).filter(([, words]) => fits(words, typed)).map(([name, words]) =>
      make("button", { type: "button", title: words.split(" ")[0], "aria-label": words.split(" ")[0], data: { drawn: name },
        onclick: () => choose(`svg:${name}${colour ? `/${colour}` : ""}`) }, drawnSign(name, colour))));
    tools.replaceChildren(make("div", { class: "tone-row", role: "group", "aria-label": "Цвет значка" }, ["", ...COLOURS].map(name =>
      make("button", { type: "button", class: "colour-dot", title: COLOUR_NAMES[name] || "Обычный", "aria-label": COLOUR_NAMES[name] || "Обычный",
        "aria-pressed": String(name === colour), data: { colour: name || "plain" }, onclick: () => {
          colour = name;
          show();
        } }, make("i", { class: name ? `back-${name}` : "" })))));
  }

  async function change(work, words) {
    try {
      await work();
      await loadOwnEmoji();
      toast(words);
    } catch (error) {
      toast(problemText(error));
    }
    show();
  }

  function ownRow(entry) {
    const name = make("input", { value: entry.name, "aria-label": `Имя: ${entry.name}`, disabled: !mayChange(entry), onchange: () =>
      change(() => call("own_emoji_change", { name: entry.name, to: name.value }), "Имя сменилось, старые тексты видят тот же эмодзи") });
    return make("div", { class: "own-emoji-row", data: { emoji: entry.name } }, ownButton(entry), name,
      make("small", { text: entry.author }), mayChange(entry) ? iconButton("trash", `Удалить: ${entry.name}`, async () => {
        if (await confirmDialog("Удалить эмодзи?", `В текстах вместо картинки останется :${entry.name}:. Файл картинки останется в git.`, "Удалить",
          { danger: true })) {
          change(() => call("own_emoji_remove", { name: entry.name }), "Эмодзи удалён");
        }
      }) : null);
  }

  function showOwn(typed) {
    list.replaceChildren(...ownEmoji.list.filter(entry => fits(`${entry.name} ${entry.former.join(" ")} ${entry.words}`, typed)).map(ownRow));
    if (!list.children.length) {
      list.append(make("p", { class: "soft", text: "Своих эмодзи пока нет: добавьте картинку, она появится у всей студии" }));
    }
    const name = make("input", { "aria-label": "Имя нового эмодзи", placeholder: "Имя, например гусь", maxlength: "32" });
    const makers = make("select", { "aria-label": "Кто добавляет эмодзи", onchange: () => setStudio({ emoji_makers: makers.value })
      .then(show, error => toast(problemText(error))) }, make("option", { value: "members", text: "Добавляют все участники" }),
    make("option", { value: "owner", text: "Добавляет только владелец" }));
    makers.value = settings.studio.emoji_makers || "members";
    const picked = make("input", { type: "file", accept: "image/*", hidden: true, data: { role: "emoji-file" }, onchange: () => {
      const [file] = picked.files;
      if (file) {
        change(async () => call("own_emoji_add", { name: name.value.trim() || file.name.replace(/\.[^.]*$/, ""), ...(await squarePicture(file)) }),
          "Эмодзи добавлен");
      }
    } });
    tools.replaceChildren(...[mayAdd() ? make("div", { class: "own-emoji-new" }, name, picked,
      button("Выбрать картинку", () => picked.click(), { class: "quiet", icon: "image", data: { role: "emoji-add" } })) : make("p", { class: "soft", text: "Новые эмодзи добавляет владелец" }),
    state.me?.role === "owner" ? makers : null].filter(Boolean));
  }

  const TABS = { emoji: ["Эмодзи", showEmoji], ...(onlyEmoji ? {} : { drawn: ["Рисованные", showDrawn] }), own: ["Свои", showOwn] };
  function show() {
    tabs.querySelectorAll("button").forEach(entry => entry.setAttribute("aria-selected", String(entry.dataset.tab === tab)));
    TABS[tab][1](field.value.trim());
  }
  tabs.append(...Object.entries(TABS).map(([name, [label]]) => make("button", { type: "button", role: "tab", text: label, data: { tab: name },
    onclick: () => {
      tab = name;
      show();
    } })));
  const picture = make("input", { type: "file", accept: "image/*", hidden: true, data: { role: "sign-file" }, onchange: async () => {
    const [file] = picture.files;
    if (file) {
      try {
        choose(await upload(file));
      } catch (error) {
        toast(problemText(error));
      }
    }
  } });
  const atRandom = () => (tab === "drawn" ? choose(`svg:${oneOf(Object.keys(DRAWN_WORDS))}/${oneOf(COLOURS)}`)
    : chooseEmoji(oneOf(findEmoji("")).sign));
  field.addEventListener("input", show);
  const opened = openDialog(title, make("div", { class: "dialog-body emoji-box" }, tabs, field, tools, list, make("div", { class: "actions" },
    canClear ? button("Убрать", () => choose(""), { class: "quiet", icon: "close", data: { role: "sign-clear" } }) : null,
    upload ? picture : null,
    upload ? button("Своя картинка", () => picture.click(), { class: "quiet", icon: "image", data: { role: "sign-upload" } }) : null,
    button("Случайный", atRandom, { class: "quiet", icon: "sync", data: { role: "sign-random" } }))));
  show();
  if (!isPhone()) {
    field.focus();
  }
  loadOwnEmoji().then(isChanged => isChanged && opened.dialog.isConnected && show()).catch(() => {});
  return opened;
}
