// The rest of the window "Кому открыта доска" (spec BD-03 §7): requests, where a right comes from, the space, the rules of the board, the
// password and day of the link, personal invitations, pages where the board is embedded, a new owner. Rare things are folded.
import { call } from "./api.mjs";
import { embedOptions } from "./embed_options.mjs";
import { confirmDialog, element, iconButton, openDialog, timeAgo, toast } from "./dom.mjs";
import { button, choose, day, fold, guarded, picker, tick } from "./page_parts.mjs";

const WORD = { view: "смотрит", comment: "комментирует", edit: "меняет", manage: "управляет" };
const TO_DO = { view: "смотреть", comment: "комментировать", edit: "менять" };
const OUTSIDE = [["view", "смотрит"], ["comment", "комментирует"], ["edit", "меняет"]];
const FROM = { list: "вы в списке", studio: "доступ студии", space: "пространство", team: "команда", author: "вы владелец доски",
  owner: "вы владелец студии", role: "ваша роль в управлении", link: "ссылка" };
const home = () => location.href.split(/[?#]/)[0];

async function copyWords(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    toast(message);
  } catch {
    openDialog("Скопируйте", element("textarea", { rows: 4, readonly: true, "aria-label": "Адрес" }, text));
  }
}

// ---------------------------------------------------------------- requests

function asksPart({ boardId, refresh }) {
  const box = element("div", { class: "stack", "data-part": "asks" });
  const answer = (ask, level) => guarded(async () => {
    await call("access_answer", { board: boardId, ask, level });
    refresh();
  }, level ? "Доска открыта" : "Отказ отправлен");
  call("access_asks", { board: boardId }).then(({ asks }) => box.replaceChildren(...asks.map(ask => element("div", { class: "askbox",
    "data-ask": ask.id }, element("div", {}, element("b", {}, ask.name), ` просит: ${TO_DO[ask.level]}. `, ask.text,
    element("span", { class: "muted" }, ` ${timeAgo(ask.created)}`)), element("div", { class: "actions" },
    element("button", { type: "button", class: "primary", "data-action": "ask-yes",
      onclick: event => answer(ask.id, ask.level)(event.currentTarget) },
      `Разрешить ${TO_DO[ask.level]}`), button("Отказать", "ask-no", answer(ask.id, "")))))), () => {});
  return box;
}

// ---------------------------------------------------------------- link: password and last day

function linkPart({ boardId, state, change }) {
  const { link, rules } = state;
  const password = element("input", { type: "text", name: "linkpassword", minlength: 6, maxlength: 100, autocomplete: "off",
    placeholder: link.has_password ? "новый пароль" : "от 6 знаков", "aria-label": "Пароль ссылки" });
  const set = (given, message) => change("link_rules", given, message);
  const limit = rules.link_days ? `Правило студии: ссылка живёт не дольше ${rules.link_days} дн.` : "";
  const days = [["", "Без срока"], ["1", "1 день"], ["7", "7 дней"], ["30", "30 дней"], ["90", "90 дней"]]
    .filter(([value]) => !rules.link_days || (value && Number(value) <= rules.link_days));
  return fold("linkrules", `Пароль и срок ссылки${link.has_password || link.until ? ": стоят" : ""}`,
    link.works ? null : element("p", { class: "problem", "data-part": "link-stopped" }, rules.link_password && !link.has_password
      ? "Ссылка не открывается: по правилу студии ей нужен пароль."
        : "Ссылка сейчас не открывается: вышел срок или так решило правило студии."),
    element("div", { class: "inline" }, password, button(link.has_password ? "Сменить" : "Поставить", "link-password",
      () => set({ password: password.value }, "Пароль стоит. Скажите его тем, кому прислали ссылку")())),
    link.has_password && !rules.link_password ? button("Убрать пароль", "link-password-off", set({ password: "" }, "Пароль убран")) : null,
    element("div", { class: "inline" }, element("span", { class: "grow" }, link.until ? `Работает до ${day(link.until)}` : "Срока нет"),
      choose([["-", "Сменить срок…"], ...days], "-", value => value !== "-" && set({ days: Number(value) }, "Срок изменён")(),
        { "data-action": "link-days", "aria-label": "Срок ссылки" })),
    limit && element("p", { class: "muted" }, limit));
}

// ---------------------------------------------------------------- personal invitations

const inviteAddress = key => `${home()}#/invite/${key}`;

function invitesPart({ boardId, state }) {
  const list = element("div", { class: "stack" });
  const level = choose(OUTSIDE, "comment", () => {}, { "aria-label": "Что можно", "data-action": "invite-level" });
  const name = element("input", { name: "invitename", maxlength: 40, placeholder: "Имя", "aria-label": "Кого зовём" });
  const email = element("input", { name: "inviteemail", type: "email", maxlength: 120, placeholder: "Почта, если письмом",
    "aria-label": "Почта" });
  const letter = (key, given) => {
    const text = `${state.title ? `Доска «${state.title}». ` : ""}Откройте на своём устройстве: ${inviteAddress(key)}\nСсылка личная, `
      + `работает 30 дней.`;
    return element("div", { class: "askbox", "data-part": "invite-made" }, element("p", {},
      "Адрес показан один раз. Его откроет один человек на одном устройстве."),
      element("input", { readonly: true, value: inviteAddress(key), "aria-label": "Адрес приглашения", "data-invite-address": "" }),
      element("div", { class: "actions" }, button("Скопировать", "invite-copy", () => copyWords(text, "Приглашение скопировано")),
        given.email ? element("a", { class: "ghost", "data-action": "invite-letter",
          href: `mailto:${encodeURIComponent(given.email)}?subject=${encodeURIComponent("Доска студии")}`
        + `&body=${encodeURIComponent(text)}` }, "Письмом") : null));
  };
  const made = element("div");
  const set = (given, message) => guarded(async () => {
    const answer = await call("invite_set", { board: boardId, ...given });
    show(answer.invites);
    made.replaceChildren(...(answer.key ? [letter(answer.key, answer.invites.find(entry => entry.id === given.invite) || {})] : []));
  }, message);
  const show = invites => list.replaceChildren(...invites.map(invite => element("div", { class: "person-row", "data-invite": invite.id },
    element("span", { class: "grow" }, invite.name || invite.email || "Без имени", element("small", { class: "muted" }, invite.taken
      ? ` вошёл(а) ${timeAgo(invite.taken)}` : invite.works ? ` ждёт до ${day(invite.until)}` : " срок вышел")),
    choose(OUTSIDE, invite.level, value => set({ invite: invite.id, level: value }, "Право изменено")(),
      { "aria-label": `Что может ${invite.name}` }),
    iconButton("redo", "Новая ссылка вместо прежней", set({ invite: invite.id, again: true }, ""),
      { "data-action": "invite-again", class: "tool small" }),
    iconButton("close", "Отозвать приглашение", set({ invite: invite.id, close: true }, "Приглашение отозвано"),
      { "data-action": "invite-close",
      class: "tool small" }))));
  call("invites", { board: boardId }).then(({ invites }) => show(invites), () => {});
  return fold("invites", "Личные приглашения людям со стороны", made, list, element("div", { class: "inline" }, name, level), email,
    button("Сделать приглашение", "invite-make", guarded(async () => {
      const given = { name: name.value.trim(), email: email.value.trim(), level: level.value };
      const { key } = await call("invite_make", { board: boardId, ...given });
      made.replaceChildren(letter(key, given));
      [name.value, email.value] = ["", ""];
      show((await call("invites", { board: boardId })).invites);
    })));
}

// ---------------------------------------------------------------- pages with this board inside

const STATE = { on: "показывается", waits: "ждёт проверки", strange: "закрыта: открыли на другом сайте" };

function embedsPart({ boardId }) {
  const list = element("div", { class: "stack" });
  const made = element("div");
  const name = element("input", { name: "embedname", maxlength: 60, placeholder: "Где это: сайт игры", "aria-label": "Где встроена" });
  const site = element("input", { name: "embedsite", maxlength: 120, placeholder: "Адрес сайта: studio.com", "aria-label": "Адрес сайта" });
  const show = embeds => list.replaceChildren(...embeds.map(entry => element("div", { class: "person-row", "data-embed": entry.id },
    element("span", { class: "grow" }, entry.name, element("small", { class: "muted" },
      ` ${entry.site || "любой сайт"} · ${STATE[entry.state] || entry.state}${
      entry.enter === "login" ? " · со входом" : entry.level && entry.level !== "view" ? ` · там можно ${TO_DO[entry.level]}` : ""}${
      entry.object ? " · одна вещь" : ""}${entry.seen_at && entry.seen_at !== entry.site ? ` · открыта на ${entry.seen_at}` : ""}${entry.views ? ` · ${entry.views} раз` : ""}`)),
    iconButton("close", "Отозвать здесь", guarded(async () => show((await call("embed_remove",
      { board: boardId, embed: entry.id })).embeds),
      "На этой странице доска закрыта"), { "data-action": "embed-remove", class: "tool small" }))));
  call("embeds", { board: boardId }).then(({ embeds }) => show(embeds), () => {});
  const options = embedOptions(boardId);
  return fold("embeds", "Доска на других страницах", list, made, name, site, options.node,
    button("Сделать код для страницы", "embed-make", guarded(async () => {
    const { key, embeds, state } = await call("embed_make", { board: boardId, name: name.value.trim(), site: site.value.trim(),
      ...options.given() });
    const code = `<iframe src="${home()}#/embed/${key}${options.tail().replaceAll("&", "&amp;")}" width="800" height="500" style="border:0" referrerpolicy="origin"></iframe>`;
    made.replaceChildren(element("div", { class: "askbox" }, state === "waits"
      ? element("p", {}, "Покажется после проверки: так решила студия.") : null,
      element("textarea", { rows: 3, readonly: true, "aria-label": "Код для страницы", "data-embed-code": "" }, code),
      button("Скопировать код", "embed-copy", () => copyWords(code, "Код скопирован"))));
    [name.value, site.value] = ["", ""];
    show(embeds);
  })), element("p", { class: "muted" }, "На другом сайте доска закроется, а вы получите уведомление."));
}

// ---------------------------------------------------------------- the space, the rules of the board, the owner

function spacePart({ boardId, state, change, refresh }) {
  const { space } = state;
  const line = space ? element("p", { "data-part": "space" }, "Стоит в пространстве ",
    element("a", { href: `#/space/${space.id}` }, space.title), space.follows
    ? ": доступ студии как у него." : space.opens ? ": его люди видят доску, доступ студии свой." : ": его людям эта доска не открыта.")
      : null;
  const move = button(space ? "Переставить в другое" : "Поставить в пространство", "space-choose", guarded(async node => {
    const { spaces } = await call("spaces", {});
    const fit = spaces.filter(entry => ["edit", "content", "manage"].includes(entry.level) && entry.id !== space?.id);
    node.replaceWith(choose([["-", "Куда…"], ...(space ? [["", "Вынуть из пространства"]] : []), ...fit.map(entry => [entry.id,
      `${entry.icon.startsWith("data:") ? "" : `${entry.icon} `}${entry.title}`])], "-", value => value !== "-" && guarded(async () => {
      await call("space_move", { board: boardId, space: value });
      refresh();
    }, value ? "Доска в пространстве, его люди её видят" : "Доска вынута")(),
      { "data-action": "space-to", "aria-label": "В какое пространство" }));
  }));
  return [line, ["edit", "manage"].includes(state.level) ? move : null, space && !space.opens && state.level === "manage"
    ? button("Открыть людям пространства", "space-open", change("space_move", { space: space.id }, "Люди пространства видят доску"))
      : null];
}

function rulesPart({ state, change }) {
  const { rules } = state;
  const set = (name, message) => value => change("board_access", { [name]: value }, message)();
  return fold("boardrules", "Правила этой доски",
    tick("Людей могут звать все, кто меняет доску", (state.inviters || state.usual_inviters) === "edit",
      isOn => set("inviters", "Сохранено")(isOn ? "edit" : "manage"),
      { "data-rule": "inviters" }),
    element("label", { class: "field" }, element("span", {}, "Копировать и скачивать"),
      choose([["", "все, кто видит"], ["comment", "кто комментирует"], ["edit", "кто меняет"],
      ["manage", "только владельцы"]], state.copying, set("copying", "Сохранено"), { "data-rule": "copying" })),
    element("label", { class: "field" }, element("span", {}, "Имя гостя по ссылке"),
      choose([["", "спрашивать, можно не отвечать"], ["must", "без имени не пускать"],
      ["no", "не спрашивать и не показывать"]], state.asks_name, set("asks_name", "Сохранено"), { "data-rule": "asks_name" })),
    rules.coowners ? null : element("p", { class: "muted" }, "Совладельцы выключены правилом студии."));
}

function ownerPart({ boardId, state, known, refresh }) {
  return fold("owner", "Передать доску", element("p", { class: "muted" }, "Новый владелец решает всё, вы остаётесь совладельцем."),
    picker({ people: known.people }, [state.owner], ({ id, name }) => confirmDialog(`Передать доску: ${name}?`,
      "Вернуть её сможет только новый владелец.", "Передать", guarded(async () => {
        await call("board_owner", { board: boardId, person: id, name });
        refresh();
      }, `Теперь владелец ${name}`)), { label: "Кому передать", "data-action": "new-owner" }));
}

// -> { first, people, link, last }: nodes for the four places of the window (manage.mjs).
export function accessParts(given) {
  const { state } = given;
  const isManager = state.level === "manage" && state.may_invite;
  const isMine = state.reasons?.length === 1 && state.reasons[0].from === "author";
  const reasons = (isMine ? [] : state.reasons
    || []).map(({ from, level, name }) => `${WORD[level] || level}: ${FROM[from] || from}${name ? ` «${name}»` : ""}`);
  const about = reasons.length ? element("p", { class: "muted", "data-part": "reasons" }, `Ваше право: ${reasons.join("; ")}.${
    reasons.length > 1 ? " Действует большее." : ""}`) : null;
  return {
    first: isManager ? [asksPart(given)] : [],
    people: [about, ...spacePart(given), isManager ? rulesPart(given) : null].filter(Boolean),
    link: [isManager && state.link.level ? linkPart(given) : null, isManager && state.rules.invites ? invitesPart(given)
      : null].filter(Boolean),
    last: isManager ? [ownerPart(given)] : [],
    embed: isManager ? [embedsPart(given)] : [element("p", { class: "muted" }, "Доску на чужую страницу ставит её владелец.")],
  };
}
