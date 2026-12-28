// Forms and readers shared by the list of boards and an open board.
import { element, field, formDialog } from "./dom.mjs";
import { icon } from "./icons.mjs";

export async function readCanvasFile(file) {
  try {
    return JSON.parse(await file.text());
  } catch (error) {
    throw new Error("это не JSON Canvas");
  }
}

// Name, project and folder are the same three questions for a new board and an old one.
export function boardForm(title, board, action, submit, more = []) {
  const known = [...new Set(JSON.parse(localStorage.getItem("boards_projects") || "[]"))];
  formDialog(title, [
    field("Название", element("input", { name: "title", value: board.title || "", maxlength: 120, required: true, autocomplete: "off" })),
    field("Проект", element("input", { name: "project", value: board.project || "", list: "projects", maxlength: 60,
      placeholder: "RailEmpire", autocomplete: "off" })),
    element("datalist", { id: "projects" }, known.map(project => element("option", { value: project }))),
    field("Папка", element("input", { name: "folder", value: board.folder || "", maxlength: 60, placeholder: "можно не заполнять",
      autocomplete: "off" })),
    ...more,
  ], action, given => submit(Object.fromEntries(Object.entries(given).map(([name, value]) => [name, value.trim()]))));
}

const FACE_PATH = {
  rectangle: "M3 5h18v14H3z", rounded: "M7 5h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4z",
    ellipse: "M12 5c5 0 9 3.100 9 7s-4 7-9 7-9-3.100-9-7 4-7 9-7z",
  diamond: "M12 3l10 9-10 9-10-9z", triangle: "M12 4l10 16H2z", arrow: "M3 9h10V4l9 8-9 8v-5H3z",
    cylinder: "M4 7c0-4 16-4 16 0v10c0 4-16 4-16 0zM4 7c0 4 16 4 16 0",
  cloud: "M7 19a4.500 4.500 0 0 1-.5-9 6 6 0 0 1 11.300 1A4 4 0 0 1 17.500 19z", elbow: "M4 18V12H20V6", curve: "M4 18C4 6 20 18 20 6",
    straight: "M4 18L20 6",
};

export function face(name) {
  const picture = icon("more");
  picture.setAttribute("stroke-width", "1.8");
  picture.firstChild.setAttribute("d", FACE_PATH[name]);
  return picture;
}
