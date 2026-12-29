// People of the studio in the wiki (spec WK-06): the directory, the page of one person, the card at a name. Who is in the studio, the
// photos, the fields and the groups belong to the accounts of the Tracker (SK-01): this screen asks them, the wiki keeps no second copy.
import { call } from "./api.js";
import { chooseFiles, formDialog, line } from "./asks.js";
import { coverClass, pickCover } from "./covers.js";
import { button, icon, make, openDialog, placeNear, toast } from "./dom.js";
import { choice, pageLink } from "./pagelist.js";
import { put, soft } from "./screens.js";
import { askTracker } from "./services.js";
import { setOwn, settings } from "./settings.js";
import { drawCrumbs } from "./side.js";
import { drawSign } from "./signview.js";
import { actions, problemText, state } from "./state.js";
import { shrinkImage, toBase64 } from "./transfer.js";

const HOVER_MS = 450;
const LEAVE_MS = 250;
const FRESH_MS = 60000;
const PHOTO_SIDE = 256;
const TABS = { "": "Справочник", table: "Таблица", groups: "Группы", invites: "Приглашения", admin: "Управление" };
export const ROLES = { owner: "владелец", member: "участник", tester: "тестировщик", guest: "гость" };
export const say = error => toast(problemText(error));
export const personAddress = name => `#/person/${encodeURIComponent(name)}`;

// An operation of the accounts. Without the Tracker the page says so in words.
export async function ask(operation, given = {}) {
  const answer = await askTracker(operation, given);
  if (!answer) {
    throw new Error("Трекер не подключён: люди и группы живут там");
  }
  return answer;
}

let kept = null;
export const forgetPeople = () => {
  kept = null;
};
// The directory for a minute: hovering over ten names asks the Tracker once.
export async function readDirectory() {
  if (!kept || Date.now() - kept.time > FRESH_MS) {
    kept = { time: Date.now(), answer: ask("directory") };
    kept.answer.catch(forgetPeople);
  }
  return kept.answer;
}

// ---------------- photos ----------------
const photos = new Map();
export function drawFace(card, className = "") {
  const box = make("span", { class: `face ${className}`, "aria-hidden": "true", text: [...card.name][0] || "?" });
  if (card.photo) {
    const mark = `${card.person}:${card.photo}`;
    if (!photos.has(mark)) {
      photos.set(mark, ask("photos", { people: [card.person] }).then(({ photos: [found] }) => found
        && URL.createObjectURL(new Blob([Uint8Array.from(atob(found.data), letter => letter.charCodeAt(0))], { type: found.type })))
          .catch(() => ""));
    }
    photos.get(mark).then(address => address && box.replaceChildren(make("img", { src: address, alt: "" })));
  }
  return box;
}

// ---------------- words about a person ----------------
export function nowWords(card) {
  if (card.away_now) {
    const today = new Date().toLocaleDateString("sv-SE");
    const period = card.away.find(entry => entry.start_date <= today && entry.end_date >= today) || card.away[0];
    return `${period.note || "Нет на месте"} до ${period.end_date.split("-").reverse().join(".")}`;
  }
  return [card.is_working === null ? "" : card.is_working ? "Работает" : "Сейчас не работает",
    card.clock ? `у них ${card.clock}` : ""].filter(Boolean).join(", ");
}
export function fieldWords(field, value, people) {
  if (field.type === "link") {
    return /^https?:\/\//.test(value)
    ? make("a",
      { href: value, target: "_blank", rel: "noopener noreferrer", text: value.replace(/^https?:\/\//, "").slice(0, 40) }) : value;
  }
  if (field.type === "person") {
    const found = people.find(entry => entry.person === value);
    return found ? make("a", { href: personAddress(found.name), text: found.name }) : "";
  }
  return field.type === "date" ? value.split("-").reverse().join(".") : String(value);
}
const contact = card =>
  (card.username
    ? make("a",
      { class: "quiet small", href: `https://t.me/${encodeURIComponent(card.username)}`, target: "_blank", rel: "noopener noreferrer" },
  icon("comment"), "Написать") : null);
const fieldLines = (card, fields, people) => fields.filter(field => card.fields[field.id])
  .map(field => make("p", {}, make("span", { class: "soft", text: `${field.title}: ` }),
  fieldWords(field, card.fields[field.id], people)));

// ---------------- the card at a name ----------------
let shownCard = null;
let hoverTimer = 0;
export function closeCard() {
  clearTimeout(hoverTimer);
  shownCard?.remove();
  shownCard = null;
}
async function showCard(anchor, name) {
  const { people, fields } = await readDirectory();
  const card = people.find(entry => entry.name.toLowerCase() === name.toLowerCase());
  if (!card || !anchor.isConnected || settings.studio.cards_off) {
    return;
  }
  closeCard();
  shownCard = make("div",
    { class: "person-card", role: "dialog", "aria-label": card.name, onpointerenter: () => clearTimeout(hoverTimer),
      onpointerleave: leaveCard },
    make("div", { class: "person-top" }, drawFace(card),
      make("div", {}, make("b", { text: card.name }), make("small", { text: card.groups.join(", ") || ROLES[card.role] }))),
    card.about ? make("p", { text: card.about }) : null, make("p", { class: "soft", text: nowWords(card) }),
    fieldLines(card, fields, people).slice(0, 3),
    make("div", { class: "actions" }, contact(card),
      make("a", { class: "quiet small", href: personAddress(card.name), onclick: closeCard, text: "Страница" })));
  document.body.append(shownCard);
  placeNear(shownCard, anchor);
}
function leaveCard() {
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(closeCard, LEAVE_MS);
}
// Names are drawn by many modules: one listener on the document serves them all. data-person or the word of a mention says who it is.
const NAMES = ".person-word, [data-person]";
const nameAt = target => {
  const place = target.closest?.(NAMES);
  return place ? { place, name: (place.dataset.person || place.textContent).replace(/^@/, "").trim() } : null;
};
export function startCards() {
  const plan = (event, delayMs) => {
    const found = nameAt(event.target);
    if (!found || settings.studio.cards_off || state.me?.role === "guest" || state.me?.link) {
      return;
    }
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => showCard(found.place, found.name).catch(() => {}), delayMs);
  };
  document.addEventListener("pointerover", event => event.pointerType === "mouse" && plan(event, HOVER_MS));
  document.addEventListener("pointerout", event => event.pointerType === "mouse" && nameAt(event.target) && leaveCard());
  // On a phone there is nothing to hover with: a tap on the name opens the same card.
  document.addEventListener("pointerup", event => event.pointerType === "touch" && plan(event, 0));
  document.addEventListener("pointerdown", event => shownCard && !shownCard.contains(event.target) && closeCard());
  document.addEventListener("keydown", event => event.key === "Escape" && closeCard());
  addEventListener("hashchange", closeCard);
}

// ---------------- the page of a person ----------------
export async function openPerson(given, isCurrent) {
  const name = given === "me" || !given ? state.me.name : given;
  const [answer, own] = await Promise.all([readDirectory().catch(() => ({ people: [], fields: [] })),
    call("person_card", { person: name })]);
  if (!isCurrent()) {
    return;
  }
  document.title = name;
  drawCrumbs("", name);
  if (own.off) {
    put(make("h1", { text: name }), soft("Владелец выключил карточки людей в этой студии."));
    return;
  }
  const card = answer.people.find(entry => entry.person === own.person)
    || { person: own.person, name: own.name, role: own.role, groups: [], fields: {}, away: [], is_working: null };
  const isMe = own.person === state.me.person;
  const redraw = () => {
    forgetPeople();
    actions.openRoute();
  };
  const list = (title, children, words) => make("section", {}, make("h2", { text: title }), children.length ? children : soft(words));
  put(make("div", { class: `person-cover ${coverClass(own.cover || "") || "back-gray"}`, data: { role: "person-cover" } }),
    make("div", { class: "person-top is-big" }, drawFace(card, "is-big"),
    make("div", {}, make("h1", { text: card.name }),
      make("p", { class: "soft", text: [ROLES[card.role], nowWords(card)].filter(Boolean).join(" · ") }))),
  card.about ? make("p", { text: card.about }) : null, ...fieldLines(card, answer.fields, answer.people),
  make("div", { class: "actions chips" }, contact(card),
    isMe ? [button("Изменить карточку", () => editCard(card, answer, redraw),
      { class: "primary small", icon: "edit", data: { role: "card-edit" } }),
    button("Фото", () => changePhoto(card, redraw), { class: "quiet small", icon: "image", data: { role: "photo" } }),
    button("Обложка",
      () => pickCover({ cover: own.cover, isPlain: true, onPick: cover => setOwn({ profile: { cover } }).then(redraw, say) }),
      { class: "quiet small", icon: "image", data: { role: "cover" } }),
    make("a", { class: "quiet small", href: `${state.config.tracker || "../tracker/"}#/account?part=card`,
      text: "Часы работы и отпуск" })] : null),
  list("Страницы", own.changed.map(page => pageLink(page)), "Здесь появятся страницы, которые этот человек создал или менял последним."),
  list("С кем работает",
    [make("div", { class: "space-people" },
      own.works_with.map(entry => make("a", { class: "chip", href: personAddress(entry.name), data: { person: entry.name } },
    icon("person"), entry.name)))].filter(() => own.works_with.length), "Общих групп и пространств пока нет."),
  list("Группы и пространства",
    [make("div", { class: "space-people" }, own.groups.map(group => make("span", { class: "chip" }, icon("people"), group.name)),
    own.spaces.map(space => make("a", { class: "chip", href: `#/space/${space.id}` },
      space.icon ? drawSign(space.icon, "", { className: "sign" }) : icon("board"), space.name)))]
    .filter(() => own.groups.length + own.spaces.length), "Пока нет."));
}

function changePhoto(card, redraw) {
  const save = given => ask("photo_set", given).then(redraw, say);
  const pick = () => chooseFiles("image/*", false, async ([file]) => {
    try {
      const { bytes, type } = await shrinkImage(file, PHOTO_SIDE);
      await save({ type, data: await toBase64(bytes) });
    } catch (error) {
      say(error);
    }
  });
  if (!card.photo) {
    pick();
    return;
  }
  const opened = openDialog("Фото",
    make("div", { class: "dialog-body" }, drawFace(card, "is-big"), make("div", { class: "actions" }, button("Убрать", () => {
    opened.close();
    save({});
  }, { class: "danger small" }), button("Выбрать другое", () => {
    opened.close();
    pick();
  }, { class: "primary small", icon: "image" }))));
}

// The input of one field of the directory. value: what is kept there now.
export function fieldInput(field, value, people) {
  const options = { "aria-label": field.title, data: { field: field.id } };
  if (field.type === "choice" || field.type === "person") {
    const list = field.type === "choice" ? field.options.map(entry => [entry, entry]) : people.map(entry => [entry.person, entry.name]);
    const select = make("select", options, [["", "Не выбрано"], ...list].map(([key, text]) => make("option", { value: key, text })));
    select.value = value || "";
    return select;
  }
  return make("input", { ...options, type: { number: "number", date: "date", link: "url" }[field.type] || "text", value: value ?? "" });
}

function editCard(card, { fields, people }, redraw) {
  const name = make("input", { "aria-label": "Имя", value: card.name, required: true, maxlength: 80 });
  const about = make("textarea", { rows: 3, "aria-label": "Чем занят", maxlength: 1000 });
  about.value = card.about || "";
  const inputs = fields.filter(field => field.editor === "self")
    .map(field => ({ field, input: fieldInput(field, card.fields[field.id], people) }));
  const closed = fields.filter(field => field.editor === "owner");
  formDialog("Моя карточка",
    [line("Имя", name, card.username ? `В упоминаниях работает и @${card.username}` : ""), line("Чем занят", about),
      ...inputs.map(({ field, input }) => line(field.title, input)),
    closed.length ? soft(`Заполняет владелец: ${closed.map(field => field.title).join(", ")}.`) : null], "Сохранить", async () => {
    await ask("profile_set",
      { name: name.value.trim(), about: about.value.trim(),
        fields: Object.fromEntries(inputs.map(({ field, input }) => [field.id, input.value])) });
    await actions.loadPeople(true);
    redraw();
  });
}

// ---------------- the directory ----------------
export async function openPeople(value, isCurrent) {
  document.title = "Люди";
  drawCrumbs("", "Люди");
  const account = await ask("account").catch(error => ({ rights: [], problem: problemText(error) }));
  if (!isCurrent()) {
    return;
  }
  const mayManage = account.rights.includes("people");
  const names = Object.keys(TABS).filter(name => name !== "admin" || mayManage);
  const body = make("div", { class: "people-body" });
  put(make("h1", { text: "Люди" }),
    make("nav", { class: "screen-tabs" },
      names.map(name => make("a", { href: `#/people${name && `/${name}`}`, "aria-current": name === value ? "page" : null,
    data: { people: name || "cards" }, text: TABS[name] }))), body);
  if (account.problem) {
    body.append(make("p", { class: "problem", text: account.problem }));
    return;
  }
  const lists = await import("./peoplelists.js");
  const draw = { table: lists.drawTable, groups: lists.drawGroups, invites: lists.drawInvites, admin: lists.drawAdmin }[value] || drawCards;
  try {
    await draw(body, account);
  } catch (error) {
    body.append(make("p", { class: "problem", text: problemText(error) }));
  }
}

async function drawCards(body) {
  const { people, fields } = await readDirectory();
  const field = make("input",
    { type: "search", "aria-label": "Найти человека", placeholder: "Имя, группа, должность", oninput: () => draw() });
  const list = make("div", { class: "people-cards" });
  const groups = [...new Set(people.flatMap(card => card.groups))].sort();
  const group = choice("Группа", "", { "": "Все группы", ...Object.fromEntries(groups.map(name => [name, name])) }, () => draw());
  function draw() {
    const typed = field.value.trim().toLowerCase().split(/\s+/);
    const shown = people.filter(card => (!group.value || card.groups.includes(group.value))
      && typed.every(word => [card.name, card.username, card.about, ...card.groups, ...Object.values(card.fields)].join(" ").toLowerCase()
        .includes(word)));
    list.replaceChildren(
      ...(shown.length
        ? shown.map(card => make("a", { class: "people-card", href: personAddress(card.name), data: { card: card.name } }, drawFace(card),
      make("div", {}, make("b", { text: card.name }), make("small", { text: card.about || card.groups.join(", ") || ROLES[card.role] }),
        make("small", { class: "soft", text: nowWords(card) }))))
      : [soft("Никого не нашлось.")]));
  }
  draw();
  body.replaceChildren(make("div", { class: "inline-form" }, field, groups.length ? group : null), list);
}
