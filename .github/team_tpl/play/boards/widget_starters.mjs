// What a widget looks like the moment it is put on the board, and where the cursor stands: ready to type, nothing to delete first.
import { kanbanFromColumns } from "./shared/widget_kanban.mjs";
import { mindFromOutline } from "./shared/widget_mind.mjs";
import { lanesFromTitles, tableFromRows } from "./shared/widget_table.mjs";
import { addBar, addTimelineRow, dayNumber, dayText } from "./shared/widget_timeline.mjs";

function timelineStarter(today) {
  const first = addTimelineRow({ rows: [] }, "Этап 1");
  const second = addTimelineRow(first.set, "Этап 2");
  const object = { ...first.set, ...second.set };
  const day = shift => dayText(dayNumber(today) + shift);
  const bar = addBar(object, first.key, { text: "Первое дело", start: today, end: day(6) });
  const next = addBar(object, second.key, { text: "Второе дело", start: day(7), end: day(13), after: [bar.key], color: "green" });
  return { ...object, ...bar.set, ...next.set };
}

export function starterOf(type, today) {
  return {
    mindmap: () => ({ set: mindFromOutline("Главная мысль"), typeAt: "node" }),
    table: () => ({ set: tableFromRows([["", "", ""], ["", "", ""], ["", "", ""]]), typeAt: "cell" }),
    kanban: () => ({ set: kanbanFromColumns([{ title: "Сделать" }, { title: "В работе" }, { title: "Готово" }]) }),
    timeline: () => ({ set: timelineStarter(today) }),
    lanes: () => ({ set: { ...lanesFromTitles(["Дорожка 1", "Дорожка 2", "Дорожка 3"]), height: 720 } }),
    doc: () => ({ set: { body: "" }, typeAt: "whole" }),
    code: () => ({ set: { body: "" }, typeAt: "whole" }),
    chart: () => ({ set: {} }),
  }[type]();
}

