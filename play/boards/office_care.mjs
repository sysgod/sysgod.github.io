// Two parts of the window of administration: planned works of the service, and teams nobody visits (spec BD-03).
import { call } from "./api.mjs";
import { element } from "./dom.mjs";
import { rulesOf } from "./office_rules.mjs";
import { button, day, table } from "./page_parts.mjs";
import { worksForm } from "./state_page.mjs";

const buildWorks = async page => [element("p", { class: "muted" },
  "За трое суток до начала у всех появится полоса, в открытых досках тоже. Само ничего не останавливается: на время переноса включите правило «Доски только читаются»."),
  element("section", { class: "rulegroup stack" }, element("h3", {}, "Когда"), worksForm(() => page.load())),
  element("a", { class: "ghost", href: "#/state" }, "Страница состояния, открыта всем")];

const KIND = { team: "Команда", space: "Пространство" };
const TRY_DAYS = 180;

async function buildIdle(page) {
  const place = element("div", { class: "stack", "data-part": "idle-plan" });
  const list = (title, rows) => [element("h3", {}, `${title}: ${rows.length}`),
    rows.length ? table(["Название", "Вид", "Владелец", "Последний раз"],
    rows.map(({ id, kind, title: name, owner, last }) =>
      [element("a", { href: `#/space/${id}` }, name), KIND[kind], owner, day(last)])) : element("p", { class: "muted" }, "Никого.")];
  const show = async days => {
    const plan = await call("idle_teams", days ? { days } : {});
    place.replaceChildren(...(plan.days ? [...list("Предупредим владельцев", plan.warn), ...list("Уйдут в корзину", plan.trash)]
      : [element("p", {}, "Правило выключено: ничего не происходит."),
        button(`Посмотреть, как было бы с ${TRY_DAYS} днями`, "idle-try", () => show(TRY_DAYS))]));
  };
  await show(0);
  return [element("p", { class: "muted" }, "Владельцам приходит уведомление и письмо, если они их включили. Доски остаются, команду можно вернуть 90 дней."),
    element("section", { class: "rulegroup stack" }, element("h3", {}, "Правило"), await rulesOf(page, ["idle_days", "idle_warn"])), place];
}

export const careParts = [
  { name: "works", group: "Обзор", title: "Работы на сервисе", words: "предупредить состояние перенос обновление простой", role: "security",
    build: buildWorks },
  { name: "idle", group: "Хранение и секреты", title: "Тихие команды", words: "заброшенная неактивная команда пространство письмо",
    role: "keeping", build: buildIdle },
];
