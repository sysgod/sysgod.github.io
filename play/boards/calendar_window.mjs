// A meeting on a board as a file of a calendar, and the days written on the board (catalogue "event-ics").
import { call } from "./api.mjs";
import { element, field, formDialog, saveFile } from "./dom.mjs";
import { button, guarded } from "./page_parts.mjs";

const two = number => String(number).padStart(2, "0");
const save = ({ file }) => saveFile(file.name.replace(/[\\/:*?"<>|]/g, " "), new Blob([file.text], { type: "text/calendar" }));

export function openMeeting(screen) {
  const next = new Date(Date.now() + 3600000);
  const day = `${next.getFullYear()}-${two(next.getMonth() + 1)}-${two(next.getDate())}`;
  formDialog("Встреча на доске", [
    field("О чём", element("input", { name: "title", maxlength: 120, placeholder: `Встреча на доске «${screen.store.board.title}»` })),
    element("div", { class: "inline" }, field("День", element("input", { name: "day", type: "date", required: true, value: day })),
      field("Начало", element("input", { name: "time", type: "time", required: true, value: `${two(next.getHours())}:00` })),
      field("Минут", element("input", { name: "minutes", type: "number", min: 5, max: 1440, required: true, value: "60" }))),
    field("Повестка", element("textarea", { name: "text", rows: 3, maxlength: 1000 })),
    element("p", { class: "muted" }, "Файл откроется в любом календаре, внутри ссылка на доску. Его можно приложить к письму."),
    element("div", { class: "actions" }, button("Все сроки с доски", "board-dates", guarded(async () => {
      const answer = await call("board_dates", { board: screen.boardId });
      if (!answer.dates.length) {
        throw new Error("На доске нет сроков: ни дорожек, ни задач с датами");
      }
      save(answer);
    }))),
  ], "Скачать файл", async ({ title, day: date, time, minutes, text }) => {
    save(await call("board_meeting", { board: screen.boardId, start: new Date(`${date}T${time}`).getTime(), minutes: Number(minutes), title,
      text }));
  });
}
