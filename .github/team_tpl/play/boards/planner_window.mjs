// The window that puts a board of planning: which team of the tracker, what the lanes are, how much fits into a sprint.
import { call, isGuest } from "./api.mjs";
import { element, field, formDialog, toast } from "./dom.mjs";
import { broughtHere } from "./tracker_watch.mjs";

const LANES = [["person", "Люди"], ["priority", "Важность"], ["type", "Вид записи"], ["none", "Без дорожек"]];
const select = (name, list, more = {}) => element("select", { name, ...more },
  list.map(([value, label]) => element("option", { value }, label)));
const numbers = (name, more) => element("input", { type: "number", name, min: 0, inputmode: "decimal", ...more });

export async function openPlanner(screen) {
  if (isGuest()) {
    toast("Доску планирования ставят люди студии", { isBad: true });
    return;
  }
  const { store } = screen;
  let teams;
  try {
    ({ teams } = await call("planner_teams", { board: store.boardId }));
  } catch (error) {
    toast(error.message, { isBad: true });
    return;
  }
  if (!teams.length) {
    toast("Доска планирования берёт спринты команды из трекера. Сначала заведите там команду: «Разработка»", { isBad: true });
    return;
  }
  const cut = field("Нарезать спринтов", numbers("sprints", { value: 3, max: 6 }));
  const chosen = select("team", teams.map(team => [team.id, `${team.title}${team.sprints ? "" : " (спринтов ещё нет)"}`]));
  const settle = () => {
    cut.hidden = teams.find(team => String(team.id) === chosen.value).sprints > 0;
  };
  chosen.onchange = settle;
  settle();
  formDialog("Доска планирования", [
    field("Команда", chosen), cut, field("Дорожки", select("lanes", LANES)),
    field("Сколько помещается в спринт", numbers("capacity", { placeholder: "например, 80" })),
    field("Считать по полю", element("input", { name: "points", placeholder: "часы оценки; или имя своего поля, «Очки»",
      autocomplete: "off" })),
    element("p", { class: "muted" }, "Перенос карточки в другой столбец меняет спринт записи в трекере. Названия и имена увидят все, кому открыта доска."),
  ], "Поставить", async ({ team, lanes, capacity, points, sprints }) => {
    const { id, rows, sprints: made } = await call("planner", { board: store.boardId, team, lanes, points, capacity: Number(capacity) || 0,
      ...(cut.hidden ? {} : { sprints: Number(sprints) || 1 }) });
    await broughtHere(store, id);
    if (store.objects.has(id)) {
      screen.tools.select([id], { isAlone: true });
      screen.tools.showWhole(store.objects.get(id));
    }
    toast(`Спринтов: ${made.length}, записей: ${rows}`);
  });
}
