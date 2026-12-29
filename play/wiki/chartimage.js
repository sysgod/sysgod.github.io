// A chart as a picture: SVG or PNG on a chosen ground, saved or copied (spec WK-03 «Графики»). The picture is a copy of what stands on the
// screen with its colours written inside, so it looks the same without the styles of the page.
import { formDialog, line } from "./asks.js";
import { button, make, toast } from "./dom.js";
import { problemText } from "./state.js";
import { selectOf } from "./tablecolumns.js";
import { draw } from "./chartdraw.js";
import { saveFile } from "./transfer.js";

const KEPT_STYLES = ["fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "fill-opacity", "opacity",
  "font-size", "font-weight",
  "font-family", "visibility"];
const GROUNDS = { white: ["Белый", "#ffffff"], none: ["Прозрачный", ""], dark: ["Тёмный", "#191a1d"] };
const EDGE = 16;
const TITLE_HEIGHT = 34;
const LEGEND_LINE = 22;
const SHARPNESS = 2;

// The chart, its name and the names of its colours as one SVG element.
function pictureOf(figure, title, ground) {
  const shown = figure.querySelector("svg.chart");
  const copy = shown.cloneNode(true);
  const [from, to] = [[shown, ...shown.querySelectorAll("*")], [copy, ...copy.querySelectorAll("*")]];
  const isDarkPage = matchMedia("(prefers-color-scheme: dark)").matches;
  const isDark = ground === "dark" || (ground === "none" && isDarkPage);
  // Words and lines of the page may be meant for the other ground.
  const ink = isDark ? "#efefef" : "#191919";
  const soft = isDark ? "#a3a9b3" : "#5c6470";
  to.forEach((node, index) => {
    const style = getComputedStyle(from[index]);
    KEPT_STYLES.forEach(name => node.setAttribute(name, style.getPropertyValue(name)));
    const name = String(from[index].getAttribute("class"));
    if (node.tagName === "text" && !name.includes("chart-inside")) {
      node.setAttribute("fill", /value|total|goal/.test(name) ? ink : soft);
    } else if (/chart-line/.test(name)) {
      node.setAttribute("stroke", isDark ? "#303030" : "#e1e4e8");
    } else if (/chart-goal/.test(name)) {
      node.setAttribute("stroke", soft);
    } else if (/chart-dot/.test(name)) {
      node.setAttribute("stroke", GROUNDS[ground][1] || (isDark ? "#191a1d" : "#ffffff"));
    }
  });
  copy.querySelectorAll(".chart-band, .chart-cross").forEach(node => node.remove());
  const [, , width, height] = shown.getAttribute("viewBox").split(" ").map(Number);
  const wide = Math.max(width, 320);
  const names = [...figure.querySelectorAll("figcaption .legend-entry:not([aria-pressed=false])")].map(entry => ({ text: entry.innerText
    .replace(/\s+/g, " ").trim(),
    colour: getComputedStyle(entry.querySelector("i")).backgroundColor }));
  let [x, y] = [0, 0];
  const legend = names.map(({ text, colour }) => {
    const long = text.length * 7 + 34;
    [x, y] = x && x + long > wide ? [0, y + LEGEND_LINE] : [x, y];
    const place = { x, y, text, colour };
    x += long;
    return place;
  });
  const legendHeight = names.length ? y + LEGEND_LINE + 10 : 0;
  const [allWidth, allHeight] = [wide + EDGE * 2, TITLE_HEIGHT + height + legendHeight + EDGE * 2];
  const whole = draw("svg", { xmlns: "http://www.w3.org/2000/svg", width: allWidth, height: allHeight,
    viewBox: `0 0 ${allWidth} ${allHeight}` });
  if (GROUNDS[ground][1]) {
    whole.append(draw("rect", { width: allWidth, height: allHeight, fill: GROUNDS[ground][1] }));
  }
  const font = getComputedStyle(figure).fontFamily;
  whole.append(draw("text", { x: EDGE, y: EDGE + 16, fill: ink, "font-size": 17, "font-weight": 600, "font-family": font }, title));
  [["x", EDGE + (wide - width) / 2], ["y", EDGE + TITLE_HEIGHT], ["width", width], ["height", height]].forEach(([name,
    value]) => copy.setAttribute(name, value));
  whole.append(copy);
  const top = EDGE + TITLE_HEIGHT + height + 14;
  legend.forEach(place => whole.append(draw("rect", { x: EDGE + place.x, y: top + place.y, width: 11, height: 11, rx: 3,
    fill: place.colour }),
    draw("text", { x: EDGE + place.x + 17, y: top + place.y + 10, fill: soft, "font-size": 13, "font-family": font }, place.text)));
  return { text: new XMLSerializer().serializeToString(whole), width: allWidth, height: allHeight };
}

async function toPng({ text, width, height }) {
  const address = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
  const picture = new Image();
  picture.src = address;
  await picture.decode();
  const canvas = make("canvas", { width: width * SHARPNESS, height: height * SHARPNESS });
  canvas.getContext("2d").drawImage(picture, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(address);
  return new Promise(resolve => canvas.toBlob(resolve, "image/png"));
}

export function imageDialog(figure, title) {
  const kind = selectOf("Файл", [["png", "PNG"], ["svg", "SVG"]], "png");
  const ground = selectOf("Фон", Object.entries(GROUNDS).map(([key, [label]]) => [key, label]), "white");
  const copy = async () => {
    try {
      const png = await toPng(pictureOf(figure, title, ground.value));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      toast("Картинка скопирована");
    } catch (problem) {
      toast(problemText(problem));
    }
  };
  formDialog("Картинка графика", [make("div", { class: "date-pair" }, line("Файл", kind), line("Фон", ground))], "Скачать", async () => {
    const picture = pictureOf(figure, title, ground.value);
    const name = title.replace(/[\\/:*?"<>|\s]+/g, " ").trim() || "График";
    saveFile(kind.value === "svg" ? new Blob([picture.text], { type: "image/svg+xml" }) : await toPng(picture), `${name}.${kind.value}`);
  }, { extra: button("Скопировать", copy, { class: "quiet" }) });
}
