// The windows of a voting: how it is set up, who has given how many votes, the result, the votings that were.
import { createButton } from "./action_hands.mjs";
import { call } from "./api.mjs";
import { pickArea } from "./area_picker.mjs";
import { element, field, openDialog, timeAgo, toast } from "./dom.mjs";

const count = (value, usual) => (Number(value) > 0 ? Number(value) : usual);

// given: { objects: chosen ones, title, votes, most, minutes }; onSave(settings) = keep them for later instead of starting (a button).
export function openVotingForm(workshop, given) {
  const { screen } = workshop;
  let { objects } = given;
  const about = element("p", { class: "muted", role: "status" });
  const tell = () => {
    about.textContent = objects.length ? `Голосуют только за выбранное: ${objects.length}.`
      : "Голосовать можно за любой объект доски.";
    everything.hidden = !objects.length;
  };
  const everything = element("button", { type: "button", class: "ghost small", onclick: () => {
    objects = [];
    tell();
  } }, "За любой");
  const title = element("input", { name: "title", maxlength: 120, placeholder: "Что берём в работу", autocomplete: "off", autofocus: true,
    value: given.title || "" });
  const votes = element("input", { name: "votes", type: "number", min: 1, max: 50, value: String(given.votes || 3), required: true });
  const most = element("input", { name: "most", type: "number", min: 1, max: 50, placeholder: "сколько хочет",
    value: given.most ? String(given.most) : "" });
  const minutes = element("input", { name: "minutes", type: "number", min: 1, max: 600, placeholder: "пока не закончат",
    value: given.minutes ? String(given.minutes) : "" });
  const read = () => ({ title: title.value.trim(), votes: count(votes.value, 3), objects, most: count(most.value),
    minutes: count(minutes.value) });
  const problem = element("p", { class: "problem", role: "alert", hidden: true });
  const area = element("button", { type: "button", class: "ghost small", "data-action": "voting-area", onclick: async () => {
    const now = read();
    close();
    const box = await pickArea(screen, "Обведите, за что голосуют. Esc: вернуться");
    const inside = box ? screen.view.objectsIn(box).map(object => object.id).filter(given.isVotable) : null;
    if (inside && !inside.length) {
      toast("Внутри нет ничего, за что голосуют");
    }
    openVotingForm(workshop, { ...given, ...now, objects: inside?.length ? inside : objects });
  } }, "Обвести область");
  const save = settings => {
    createButton(screen, { act: "voting", text: settings.title, actVotes: settings.votes, actMost: settings.most,
      actMinutes: settings.minutes,
      actObjects: settings.objects });
  };
  const form = element("form", { class: "stack", onsubmit: async event => {
    event.preventDefault();
    problem.hidden = true;
    try {
      await workshop.startVoting(Object.fromEntries(Object.entries(read()).filter(([, value]) => value !== undefined)));
      close();
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
    }
  } }, field("О чём", title), element("div", { class: "fieldrow" }, field("Голосов у каждого", votes),
    field("За один объект не больше", most)),
  field("Минут, можно не заполнять", minutes), about, element("div", { class: "actions" }, area, everything),
  element("p", { class: "muted" }, "Чужие голоса видны только в конце."), problem,
  element("div", { class: "actions" }, element("button", { type: "submit", class: "primary" }, "Начать"),
    element("button", { type: "button", class: "ghost", "data-action": "voting-keep", onclick: () => {
      close();
      save(read());
    } }, "Положить на доску кнопкой")));
  tell();
  const close = openDialog("Голосование", form);
}

// How many each has given. For what, nobody learns before the end.
export function openVoters({ title, people, votes }) {
  openDialog(`Кто голосует: ${title}`, people.length ? element("ul", { class: "voters" }, people.map(person => element("li", {},
    element("span", { class: "grow" }, person.name), element("span", { class: "muted" }, `${person.votes} из ${votes}`),
    element("b", {}, person.done ? "готов" : "думает")))) : element("p", {}, "Пока никто не отдал голоса."));
}

export function openVotingResult(workshop, voting) {
  const { screen } = workshop;
  const { store } = screen;
  const name = element("input", { value: voting.title, maxlength: 120, "aria-label": "Название голосования",
    "data-action": "voting-name" });
  const rename = element("form", { class: "inlineform", onsubmit: async event => {
    event.preventDefault();
    const answer = await workshop.ask("voting_set", { id: voting.id, title: name.value });
    if (answer) {
      close();
      workshop.showPast(answer);
    }
  } }, name, element("button", { type: "submit", class: "ghost" }, "Переименовать"));
  const sure = element("button", { type: "button", class: "danger", "data-action": "voting-remove", onclick: async () => {
    if (!sure.dataset.isSure) {
      sure.dataset.isSure = "1";
      sure.textContent = "Удалить навсегда?";
      return;
    }
    if (await workshop.ask("voting_remove", { id: voting.id })) {
      close();
      workshop.forgetPast(voting.id);
      toast("Итоги удалены");
    }
  } }, "Удалить итоги");
  const close = openDialog(voting.title, [
    element("p", { class: "muted" }, `Голосовали: ${voting.voted}. Начало: ${timeAgo(voting.created)}, ${voting.by}`),
    voting.results.length ? element("ol", { class: "results" }, voting.results.map(({ object, text, count: given }) => element("li", {},
      element("button", { type: "button", class: "ghost", disabled: !store.objects.has(object), onclick: () => {
        close();
        screen.showObject(store.objects.get(object));
      } }, element("b", {}, String(given)), element("span", {}, text))))) : element("p", {}, "Никто не отдал голоса."),
    voting.people.length ? element("p", { class: "muted" },
      `Отдали: ${voting.people.map(person => `${person.name} ${person.votes}`).join(", ")}`)
      : null,
    ...(voting.may_change && store.canDiscuss ? [rename, element("div", { class: "actions" }, sure)] : []),
  ]);
}

export async function openVotings(workshop) {
  const { boardId } = workshop.screen;
  try {
    const { votings } = await call("votings", { board: boardId });
    const close = openDialog("Голосования этой доски", votings.length ? element("div", { class: "stack" }, votings.map(voting =>
      element("button", { type: "button", class: "ghost wide", "data-voting": voting.id, onclick: async () => {
        close();
        const whole = await workshop.ask("voting", { id: voting.id });
        whole && !whole.open && workshop.showPast(whole);
      } }, element("span", {}, voting.title), element("span", { class: "muted" }, voting.open ? "идёт"
        : `${timeAgo(voting.created)}, голосовали: ${voting.voted}`)))) : element("p", {}, "На этой доске ещё не голосовали."));
  } catch (error) {
    toast(error.message, { isBad: true });
  }
}
