// The studio's own line icons, 24x24, drawn with the colour of the text around them.
const ICONS = {
  select: "M5 3l13 8.5-6 1.2-3 5.8z",
  hand: "M7 12V6.5a1.5 1.5 0 0 1 3 0V11V4.5a1.5 1.5 0 0 1 3 0V11V5.5a1.5 1.5 0 0 1 3 0V12V8.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 "
    + "6h-1.5a6 6 0 0 1-5-2.7L3.6 14a1.5 1.5 0 0 1 2.4-1.7z",
  sticky: "M4 4h16v10l-6 6H4zM20 14h-6v6",
  text: "M5 7V5h14v2M12 5v14M9 19h6",
  shape: "M4 10h10v10H4zM10 7a5.5 5.5 0 1 1 7 7",
  connector: "M5 19c0-9 14-5 14-14M14.500 7.500L19 4.500L21.500 9",
  frame: "M8 3v18M16 3v18M3 8h18M3 16h18",
  pen: "M4 20l1.200-5L16.500 3.700l3.800 3.800L9 18.800zM14 6l4 4",
  marker: "M9 14l-3 3v2h4l2-2M9 14l8-10 4 4-9 9zM4 21h16",
  eraser: "M8 20l-5-5L14 4l6.500 6.500L11 20zM8.500 9.500L15 16M8 20h12",
  comment: "M4 5h16v11h-9l-5 4v-4H4zM8 9h8M8 12h5",
  vote: "M8 11v9H4v-9zM8 11l4-7c1.700 0 2.600 1.200 2.200 3L13.500 10H19a1.800 1.800 0 0 1 1.800 2.200l-1.300 6A2.300 2.300 0 0 1 "
    + "17.300 20H8",
  picture: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.500 9.500h.01",
  card: "M5 4h14v16H5zM8.500 9l1.500 1.500L12.500 8M8.500 15l1.500 1.500 2.500-2.500M15 10h1.500M15 16h1.500",
  wiki: "M5 4h9l5 5v11H5zM14 4v5h5M8 13h8M8 16.500h6",
  link: "M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-5.700-5.700L12 7M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 5.700 5.700L12 17",
  template: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  back: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  up: "M5 15l7-7 7 7",
  down: "M5 9l7 7 7-7",
  undo: "M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3",
  redo: "M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3",
  history: "M4 12a8 8 0 1 0 2.500-5.800L4 8.500M4 4v4.500h4.500M12 8v4.500l3 2",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5",
  copy: "M9 9h11v11H9zM15 9V4H4v11h5",
  search: "M10.500 4a6.500 6.500 0 1 0 0 13a6.500 6.500 0 1 0 0-13M15.500 15.500L20 20",
  lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3",
  unlock: "M6 11h12v9H6zM8.500 11V7a3.500 3.500 0 0 1 6.800-1.200",
  group: "M4 4h9v9H4zM11 11h9v9h-9z",
  front: "M8 8h12v12H8zM4 16V4h12",
  align: "M4 3v18M8 6h12v4H8zM8 14h7v4H8z",
  bold: "M7 5h6a3.500 3.500 0 0 1 0 7H7zM7 12h7a3.500 3.500 0 0 1 0 7H7z",
  fit: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  play: "M7 4l12 8-12 8z",
  help: "M9 9a3 3 0 1 1 4.500 2.600c-1 .6-1.500 1.200-1.500 2.400M12 17.500h.01M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18",
  export: "M12 4v11M7.500 11l4.500 4.500 4.500-4.500M4 20h16",
  import: "M12 16V5M7.500 9L12 4.500 16.500 9M4 20h16",
  task: "M4 4h16v16H4zM8 12l3 3 5-6",
  check: "M5 12.500l4.500 4.500L19 7.500",
  edit: "M4 20l1-4L16 5l3 3L8 19zM13 20h7",
  select_more: "M4 4h7v7H4zM17 13v8M13 17h8M13 4h7M4 14v6",
  map: "M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2zM9 4v14M15 6v14",
  arrow_line: "M4 12h15M14 7l5 5-5 5",
  folder: "M3 6h7l2 2h9v11H3z",
  board: "M3 5h18v14H3zM7 9h4v4H7zM14 9h3M14 13h3",
};

const SPACE = "http://www.w3.org/2000/svg";

export function icon(name, size = 20) {
  const picture = document.createElementNS(SPACE, "svg");
  const attributes = {
    viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": name === "more" ? 3 : 1.8,
      "stroke-linecap": "round",
    "stroke-linejoin": "round", "aria-hidden": "true",
  };
  Object.entries(attributes).forEach(([attribute, value]) => picture.setAttribute(attribute, value));
  const path = document.createElementNS(SPACE, "path");
  path.setAttribute("d", ICONS[name]);
  picture.append(path);
  return picture;
}
