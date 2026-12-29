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
  crop: "M7 2v15h15M2 7h15v15",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  video: "M3 6h18v12H3zM10 9v6l5-3z",
  back10: "M5 7.500a9 9 0 1 1-1.700 7M5 3v4.500h4.500M9.500 10v6M13 11.500a1.500 1.500 0 0 1 3 0v3a1.500 1.500 0 0 1-3 0z",
  forward10: "M19 7.500a9 9 0 1 0 1.700 7M19 3v4.500h-4.500M9 10v6M12.500 11.500a1.500 1.500 0 0 1 3 0v3a1.500 1.500 0 0 1-3 0z",
  sound: "M4 9.500h4L13 5v14l-5-4.500H4zM16 9q2 3 0 6M18.500 6.500q4 5.500 0 11",
  notes: "M4 4h16v16H4zM14 4v16M7 8h4M7 12h4M7 16h4",
  planner: "M4 4h16v16H4zM9.300 4v16M14.700 4v16M4 9h16M6 12h1.500M11 12h2M16.500 12h1.500M11 15h2",
  mic: "M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6",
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
  mindmap: "M9 9h6v6H9zM15 12h2M17 6h4M17 18h4M17 6v12M3 12h6",
  table: "M4 5h16v14H4zM4 10h16M4 14.500h16M10 5v14",
  kanban: "M4 4h16v16H4zM7 7h3v9H7zM14 7h3v5h-3z",
  timeline: "M4 4v16M7 6h7M10 11h8M14 16h6",
  doc: "M6 3h9l4 4v14H6zM9 9h6M9 13h7M9 17h5",
  code: "M9 8l-5 4 5 4M15 8l5 4-5 4",
  chart: "M4 4v16h16M8 16v-5M12.500 16V7M17 16v-7",
  chart_bar: "M4 4v16h16M8 16v-5M12.500 16V7M17 16v-7",
  chart_line: "M4 4v16h16M7 15l4-5 4 2 5-6",
  chart_pie: "M12 3a9 9 0 1 0 9 9h-9zM15 3.500a9 9 0 0 1 5.500 5.500H15z",
  lanes: "M4 5h16v14H4zM8 5v14M8 12h12",
  row: "M4 5h16v5H4zM12 14v6M9 17h6",
  column: "M5 4h5v16H5zM14 12h6M17 9v6",
  header: "M4 5h16v14H4zM4 10h16M7 7.500h5",
  child: "M3 9h7v6H3zM10 12h4M17 9v6M14 12h6",
  brother: "M5 4h14v6H5zM12 13v7M8.500 16.500h7",
  newcard: "M4 5h16v7H4zM12 15v6M9 18h6",
  newbar: "M3 7h13M8 12h9M12 15v6M9 18h6",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5",
  star: "M12 3.500l2.600 5.500 6 .800-4.400 4.200 1.100 6-5.300-2.900-5.300 2.900 1.100-6L3.400 9.800l6-.800z",
  clock: "M12 4a8.500 8.500 0 1 0 0 17a8.500 8.500 0 1 0 0-17M12 8v5l3 2M9 2h6",
  pause: "M8 5v14M16 5v14",
  smile: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M8 14c2 3 6 3 8 0M9 9.500h.01M15 9.500h.01",
  people: "M9 11a3.500 3.500 0 1 0 0-7a3.500 3.500 0 1 0 0 7M2.500 20c0-8 13-8 13 0M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14c2.500.800 "
    + "3.500 3 3.500 6",
  rows: "M4 6h16M4 12h16M4 18h16",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  eye: "M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  hidden: "M4 4l16 16M6.500 7.500C4 9.300 2.500 12 2.500 12S6 18.500 12 18.500c1.500 0 2.900-.4 4-1M10 5.700c.6-.1 1.300-.2 2-.2 6 0 "
    + "9.500 6.500 9.500 6.500",
  smart: "M3 21l1-4L13 8l3 3-9 9zM17 3v4M15 5h4M20 10v3M18.500 11.500h3",
  lasso: "M7 15.500C4.500 14.500 3 12.500 3 10.500 3 7 7 4.500 12 4.500s9 2.500 9 6-4 6-9 6c-1 0-2-.1-3-.3M9 16.500a2 2 0 1 0-3 "
    + "1.500c.5 1 .3 2-1 2.500",
  flip_x: "M12 3v18M9 7v10H3zM15 7v10h6z",
  flip_y: "M3 12h18M7 9h10V3zM7 15h10v6z",
  scheme: "M4 4h6v5H4zM14 15h6v5h-6zM7 9v8.500h7M14 4h6v5h-6zM10 6.500h4",
  italic: "M10 5h7M7 19h7M14 5l-4 14",
  underline: "M7 4v7a5 5 0 0 0 10 0V4M6 20h12",
  strike: "M4 12h16M16.500 7.500C15 4.500 8 4.500 8 8.500M8 16c1.500 4 9 3.500 8.500-1",
  align_left: "M4 6h16M4 12h9M4 18h13",
  align_center: "M4 6h16M7.500 12h9M5.500 18h13",
  align_right: "M4 6h16M11 12h9M7 18h13",
  valign_top: "M4 4h16M12 20V8M8 12l4-4 4 4",
  valign_middle: "M4 12h16M12 3v5M12 21v-5M10 6l2 2 2-2M10 18l2-2 2 2",
  valign_bottom: "M4 20h16M12 4v12M8 12l4 4 4-4",
  bullets: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  numbers: "M10 6h10M10 12h10M10 18h10M4 4.500L5.500 4v5M4 14.500c0-1.500 2.500-1.500 2.500 0L4 18.500h2.700",
  pipette: "M4 20l1-4L14 7l3 3-9 9zM13 5l6 6M16 8l3-3",
  swap: "M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4",
  size: "M4 9V4h5M20 15v5h-5M4 4l7 7M20 20l-7-7",
  tag: "M4 4h8l8 8-8 8-8-8zM8 8h.01",
  painter: "M5 4h12v5H5zM17 6h3v6h-8v3M10.500 15h3v6h-3z",
  many: "M8 8h12v12H8zM5 16V5h11",
  board: "M3 5h18v14H3zM7 9h4v4H7zM14 9h3M14 13h3",
};

// Icons of the blocks. A name that is taken stops the page at once: two blocks with one name would swap each other's pictures.
export function addIcons(icons) {
  for (const [name, path] of Object.entries(icons)) {
    if (Object.hasOwn(ICONS, name)) {
      throw new Error(`there is already an icon "${name}"`);
    }
    ICONS[name] = path;
  }
}

const SPACE = "http://www.w3.org/2000/svg";

export const hasIcon = name => Object.hasOwn(ICONS, name || "");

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
