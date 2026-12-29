// Words of goals: how a goal is measured, its number with a unit, its period, weights inside the goal above.

export const MEASURE_NAME = { manual: "число, пишем сами", items: "доля закрытых записей", milestones: "доля закрытых вех проектов",
  projects: "доля законченных проектов",
  field: "сумма своего поля записей", goals: "среднее по вложенным целям", goals_sum: "сумма чисел вложенных целей" };
export const OUTCOME_NAME = { achieved: "достигли", partial: "частично", missed: "не достигли", dropped: "отказались" };
export const UNIT_KIND = { number: "число", percent: "проценты", money: "деньги", yes: "да или нет" };
export const REMIND = [[0, "не напоминать"], [7, "раз в неделю"], [14, "раз в две недели"], [30, "раз в месяц"], [90, "раз в квартал"]];
const digits = new Intl.NumberFormat("ru", { maximumFractionDigits: 2 });

export function amountText({ unit_kind: kind, unit }, value) {
  if (kind === "yes") {
    return value ? "да" : "нет";
  }
  const sign = kind === "percent" ? "%" : unit || (kind === "money" ? "$" : "");
  return `${digits.format(value || 0)}${sign ? ` ${sign}` : ""}`;
}

export const isCounted = goal => !["manual", "field", "goals_sum"].includes(goal.measure);
export const numberText = goal => (isCounted(goal) ? goal.parts ? `${goal.parts.closed} из ${goal.parts.total}` : ""
  : goal.unit_kind === "yes" ? amountText(goal, goal.value) : `${amountText(goal, goal.value)} из ${amountText(goal, goal.target_value)}`);

// What part of the goal above this one makes: always a hundred together.
export function weightShare(goal, goals) {
  const beside = goals.filter(other => other.parent === goal.parent);
  const whole = beside.reduce((sum, other) => sum + other.weight, 0);
  return whole ? Math.round(goal.weight / whole * 100) : 0;
}

export const teamName = (teams, id) => teams.find(team => team.id === id)?.name || "";

// «2027 Q1» is how the service keeps a period; people read «1 квартал 2027».
export const periodName = period => period.replace(/^(\d{4}) ([QH])(\d)$/,
  (_, year, part, number) => `${number} ${part === "Q" ? "квартал" : "полугодие"} ${year}`);
