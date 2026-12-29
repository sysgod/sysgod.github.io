// A button on the board: what a press on it starts, how it is set up. The settings are plain fields of the object
// (shared/kinds_meeting.mjs).
// Another block adds what a button can do with addAct(name, run) and its line in ACTS.
import { ACTS } from "./shared/kinds_meeting.mjs";
import { TIMER_MUSIC } from "./shared/meeting_words.mjs";
import { shortText, TRAITS } from "./shared/objects.mjs";
import { hasTemplate } from "./shared/templates.mjs";
import { element, field, formDialog, toast } from "./dom.mjs";
import { follow } from "./board_links.mjs";
import { REACTIONS } from "./live_board.mjs";
import { putTemplate } from "./put_template.mjs";
import { openShelf } from "./shelf.mjs";

const VOTABLE = TRAITS.votable;
const SIZE = { width: 240, height: 64 };

const RUNS = {
  timer: ({ workshop }, { actMinutes = 5, actMusic = "" }) => workshop.ask("timer",
    { action: "start", minutes: actMinutes, music: actMusic }),
  voting: async (screen, { text = "", actVotes = 3, actMost, actMinutes, actObjects = [] }) => {
    const { workshop, store } = screen;
    if (workshop.voting?.open) {
      toast("Голосование уже идёт");
      return;
    }
    // What was thrown away since the button was made does not hold up the voting.
    const objects = actObjects.filter(id => VOTABLE.includes(store.objects.get(id)?.type));
    await workshop.startVoting({ title: text, votes: actVotes, objects, ...(actMost ? { most: actMost } : {}),
      ...(actMinutes ? { minutes: actMinutes } : {}) }).catch(error => toast(error.message, { isBad: true }));
  },
  goto: (screen, { actTarget }) => (actTarget ? follow(screen, actTarget) : toast("У кнопки не выбрано, куда вести")),
  template: async (screen, { actTemplate }) => {
    if (!actTemplate) {
      toast("У кнопки не выбран шаблон");
      return;
    }
    await putTemplate(screen, { id: actTemplate, own: !hasTemplate(actTemplate) }).catch(error => toast(error.message, { isBad: true }));
  },
  hidden: async ({ workshop }) => {
    const isOn = !!workshop.meeting.private;
    await workshop.ask("private_mode", { on: !isOn });
  },
  bring: ({ live }) => live.callEverybody(),
  show: ({ common }) => common.begin(),
  reaction: ({ live }, { actEmoji = "🎉" }) => live.react(actEmoji),
};

const ACT_FORMS = {};

// form(screen, object, { number, choice }) -> () => [{ node, read() -> fields }]: what the form of the button asks for this act.
export function addAct(name, run, form = null) {
  ACT_FORMS[name] = form;
  if (RUNS[name]) {
    throw new Error(`a button already does "${name}"`);
  }
  RUNS[name] = run;
}

// What the form of a button asks for, by what it does. -> { node, read() -> fields }
function settingsOf(screen, object) {
  const { store, tools } = screen;
  const number = (name, label, value, most, more = {}) => {
    const input = element("input", { type: "number", min: 1, max: most, value: value ? String(value) : "", "data-act": name,
      inputmode: "numeric", ...more });
    return { node: field(label, input), read: () => ({ [name]: Number(input.value) > 0 ? Number(input.value) : null }) };
  };
  const choice = (name, label, options, value) => {
    const select = element("select", { "data-act": name }, options.map(([id, words]) => element("option", { value: id }, words)));
    select.value = value;
    return { node: field(label, select), read: () => ({ [name]: select.value || null }) };
  };
  const others = tools.selected.filter(other => other.id !== object.id);
  const parts = {
    timer: () => [number("actMinutes", "Минут", object.actMinutes || 5, 600), choice("actMusic", "Музыка", [["", "Без музыки"],
      ...Object.entries(TIMER_MUSIC)], object.actMusic || "")],
    voting: () => {
      const chosen = others.filter(other => VOTABLE.includes(other.type)).map(other => other.id);
      const objects = chosen.length ? chosen : object.actObjects || [];
      return [number("actVotes", "Голосов у каждого", object.actVotes || 3, 50),
        number("actMost", "За один объект не больше", object.actMost, 50,
        { placeholder: "сколько хочет" }), number("actMinutes", "Минут", object.actMinutes, 600, { placeholder: "пока не закончат" }),
      { node: element("p", { class: "muted" }, objects.length
        ? `Голосуют за выбранное: ${objects.length}` : "Голосуют за любой объект доски"),
        read: () => ({ actObjects: objects.length ? objects : null }) }];
    },
    goto: () => {
      const places = [...store.objects.values()].filter(other => other.type === "frame" || other.id === object.actTarget
        || others.includes(other)).map(other => [other.id, shortText(other, 50)]);
      return [places.length ? choice("actTarget", "Куда", places, object.actTarget || others[0]?.id || places[0][0])
        : { node: element("p", { class: "muted" }, "Сначала сделайте рамку или выберите вещь, к которой вести."), read: () => ({}) }];
    },
    template: () => {
      let { actTemplate = "" } = object;
      const button = element("button", { type: "button", class: "ghost", "data-act": "actTemplate", onclick: () => openShelf({
        title: "Какой шаблон ставит кнопка", onTake: template => {
          actTemplate = template.id;
          button.textContent = `Шаблон: ${template.title}`;
        } }) }, actTemplate ? "Шаблон выбран. Другой" : "Выбрать шаблон");
      return [{ node: button, read: () => ({ actTemplate: actTemplate || null }) }];
    },
    reaction: () => [choice("actEmoji", "Какая", REACTIONS.map(emoji => [emoji, emoji]), object.actEmoji || "🎉")],
  }[object.act] || ACT_FORMS[object.act]?.(screen, object, { number, choice });
  return parts ? parts() : [];
}

function openForm(screen, object, action, save) {
  let current = { ...object };
  let parts = settingsOf(screen, current);
  const box = element("div", { class: "stack" }, parts.map(part => part.node));
  const kind = element("select", { name: "act", "data-act": "act", onchange: () => {
    current = { ...current, act: kind.value };
    parts = settingsOf(screen, current);
    box.replaceChildren(...parts.map(part => part.node));
  } }, Object.entries(ACTS).map(([name, { label }]) => element("option", { value: name }, label)));
  kind.value = current.act;
  formDialog("Кнопка на доске", [field("Что делает нажатие", kind),
    field("Что написано", element("input", { name: "text", maxlength: 120, value: object.text || "", autocomplete: "off",
      placeholder: "можно не заполнять" })), box], action, ({ text }) =>
    save({ act: kind.value, text: text.trim(), ...Object.assign({}, ...parts.map(part => part.read())) }));
}

const clean = set => Object.fromEntries(Object.entries(set).filter(([, value]) => value !== null && value !== undefined && value !== ""));

export function createButton(screen, set) {
  const { tools } = screen;
  return tools.create("action", tools.freePoint("action", SIZE), { ...clean(set), ...SIZE }, { isTyped: false });
}

export class ActionHands {
  constructor(meeting) {
    this.meeting = meeting;
    this.screen = meeting.screen;
    this.screen.actions = this;
  }

  openNew() {
    openForm(this.screen, { act: "timer" }, "Поставить", set => createButton(this.screen, set));
  }

  change(object) {
    openForm(this.screen, object, "Готово", set => this.screen.store.edit([{ id: object.id, set }]));
  }

  // Who may not run it is told so at once; the service would refuse as well.
  async run(object) {
    const { needs } = ACTS[object.act] || {};
    if ((needs && !this.meeting.may(needs)) || (object.act === "template" && !this.screen.store.canEdit)) {
      toast("Эту кнопку нажимает тот, кто ведёт встречу");
      return;
    }
    await RUNS[object.act]?.(this.screen, object);
  }
}
