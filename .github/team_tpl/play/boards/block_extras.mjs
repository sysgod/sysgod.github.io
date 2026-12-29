// Block "extras": more in the simple widgets: grids, cells, mind maps, schemes of people, own charts, date grids, Excel (spec BD-03)
import { followGrids, settleGrid } from "./shared/widget_grid.mjs";
import { openNumbers, ownChart } from "./extras_chart.mjs";
import { datesForm, datesHands } from "./extras_dates.mjs";
import { gridHands } from "./extras_grid.mjs";
import { openWire } from "./extras_wire.mjs";
import { openPeopleFile, peopleHands } from "./extras_people.mjs";
import { isSheetFile, openSheetFile, openSize, PasteChoice } from "./extras_sheets.mjs";

const RESETTLE_MS = 900;

// Two people may put things into one grid at the same moment; when both changes are here, whoever put something settles it once more.
function keepGrids({ store }) {
  let timer = 0;
  const follow = (changes, objects) => {
    const more = followGrids(changes, objects);
    if (more.length) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const grids = [...store.objects.values()].filter(object => object.type === "grid" && !object.locked);
        const late = store.canEdit && !store.draft.size ? grids.flatMap(grid => settleGrid(grid, store.objects)) : [];
        if (late.length) {
          store.edit(late, { isUndoable: false, isStep: true });
        }
      }, RESETTLE_MS);
    }
    return more;
  };
  store.companions.push(follow);
  return { close: () => clearTimeout(timer) };
}

export const extrasBlock = {
  name: "extras",
  icons: {
    grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
    edges: "M4 4h16v16H4zM4 12h16M12 4v16",
    merge: "M4 5h16v14H4zM8 12h3M16 12h-3M9.500 10.500L11 12l-1.500 1.500M14.500 10.500L13 12l1.500 1.500",
    split: "M4 5h16v14H4zM12 5v14M9 12H6.500M15 12h2.500",
    wireframe: "M7 3h10a1.500 1.500 0 0 1 1.500 1.500v15a1.500 1.500 0 0 1 -1.500 1.500h-10a1.500 1.500 0 0 1 -1.500 -1.500v-15a1.500"
      + " 1.500 0 0 1 1.500 -1.500zM9 8h6M9 11.500h6M9.500 16h5",
    date_grid: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9.500 10v10M14.500 10v10",
    org_chart: "M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4",
    org_chart_file: "M9 3h6v5H9zM3 15h6v5H3zM12 8v4M6 15v-3h9M17 14v7M14.500 18.500L17 21l2.500-2.500",
    vacancy: "M4 6h3M10 6h4M17 6h3M4 18h3M10 18h4M17 18h3M4 9v2M4 14v1M20 9v2M20 14v1M12 9v6M9 12h6",
    crewfields: "M4 6h2M9 6h11M4 12h2M9 12h11M4 18h2M9 18h7",
    crewfilter: "M4 5h16l-6 7v6l-4 2v-8z",
    crewlook: "M12 3a9 9 0 1 0 0 18c2 0 2-1.500 1.500-2.500S14 16 16 16h2a3 3 0 0 0 3-3c0-6-4-10-9-10zM7.500 12v.1M9.500 8v.1M14.500 8v.1",
    chart_ring: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 3v5M20 15l-4.500-1.500",
    chart_area: "M4 4v16h16M6 18v-5l4-4 4 3 5-6v12z",
    chart_stacked: "M4 4v16h16M7 20v-9h4v9M7 15h4M14 20V6h4v14M14 11h4M14 16h4",
    chart_own: "M4 4v16h16M8 16v-5M12.500 16V7M17 6v6M14 9h6",
    chartlook: "M4 6h16M4 12h10M4 18h7M17 13v6M14 16h6",
    line_curve: "M4 18C12 18 12 6 20 6",
    line_straight: "M4 18L20 6",
    line_elbow: "M4 18H12V6H20",
    between: "M3 12h5M16 12h5M8 8h8v8H8zM12 10.500v3M10.500 12h3",
    plate_oval: "M12 6c5 0 9 2.500 9 6s-4 6-9 6-9-2.500-9-6 4-6 9-6z",
    plate_round: "M7 7h10a5 5 0 010 10H7A5 5 0 017 7z",
    plate_box: "M3 7h18v10H3z",
    mindlines: "M3 12h4c4 0 3-6 7-6h7M7 12h14M7 12c4 0 3 6 7 6h7",
    branch: "M4 12h5M9 12V6h5M9 12v6h5M14 4h6v4h-6zM14 16h6v4h-6z",
    turn_up: "M8 20V8M8 8L5 11M8 8l3 3M14 19h6M14 15h6M17 19V9",
    turn_down: "M8 4v12M8 16l-3-3M8 16l3-3M14 5h6M14 9h6M17 5v10",
  },
  widgets: { grid: gridHands, people: peopleHands, dates: datesHands },
  insert: (screen, button) => [["Списки и схемы", [
    { name: "grid", label: "Сетка, таблица по размеру", run: () => openSize(screen, button, "grid") },
    { name: "date_grid", label: "Сетка дат", run: () => datesForm(screen.tools) },
    { name: "wireframe", label: "Экраны и их детали", run: () => openWire(screen, button) },
    { name: "org_chart", label: "Схема подчинения", run: () => screen.tools.addWidget("people") },
    { name: "org_chart_file", label: "Схема подчинения из CSV", run: () => openPeopleFile(screen.tools) },
    { name: "chart_own", label: "График, свои числа", run: () => {
      const made = screen.tools.addWidget("chart", ownChart());
      if (made) {
        openNumbers(screen.tools, made.id);
      }
    } }]]],
  takeFile(screen, file, place) {
    if (!isSheetFile(file)) {
      return false;
    }
    openSheetFile(screen, file, place);
    return true;
  },
  start(screen) {
    const choice = new PasteChoice(screen);
    screen.tools.addEventListener("pastedrows", ({ detail }) => choice.show(detail), { signal: screen.stop.signal });
    return [choice, keepGrids(screen)];
  },
};
