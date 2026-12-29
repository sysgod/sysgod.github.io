// A chart as a picture: the same drawing on a white sheet with its title and legend. The colours of the page come in as they are now
// computed.
import { html, raw } from "tracker/base";

const WIDTH = 1000;
const EDGE = 40;
const HEAD = 84;
const LINE = 34;
const TAKEN = ["fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linejoin", "stroke-linecap", "opacity", "font-size",
  "font-weight", "text-anchor"];

// A picture lives without the style sheet of the page: every mark carries its own look.
function withLook(drawing) {
  const copy = drawing.cloneNode(true);
  const originals = [drawing, ...drawing.querySelectorAll("*")];
  [copy, ...copy.querySelectorAll("*")].forEach((element, index) => {
    const style = getComputedStyle(originals[index]);
    TAKEN.forEach(name => element.setAttribute(name, style.getPropertyValue(name)));
    ["class", "data-tips", "data-act", "data-name", "data-chart"].forEach(name => element.removeAttribute(name));
  });
  copy.querySelectorAll("title").forEach(title => title.remove());
  return copy;
}

const colorOf = element => getComputedStyle(element).backgroundColor;

function legendRows(panel) {
  return [...panel.querySelectorAll(".legend span, .legend .slicename")].filter(entry => entry.querySelector("i"))
    .map(entry => ({ color: colorOf(entry.querySelector("i")), title: entry.textContent.replace(/\s+/g, " ").trim() }));
}

function barsPicture(panel, ink) {
  const bars = [...panel.querySelectorAll(".hbar")];
  const left = 320;
  const room = WIDTH - left - EDGE - 110;
  const text = bars.map((bar, index) => {
    const share = parseFloat(bar.querySelector("i b").style.width) / 100;
    const top = HEAD + index * LINE;
    const name = bar.querySelector("span").textContent;
    return html`<text x="${EDGE}" y="${top + 16}" fill="${ink}">${name.length > 34 ? `${name.slice(0, 33)}…` : name}</text>
      <rect x="${left}" y="${top}" width="${Math.max(2, share * room)}" height="20" rx="4" fill="${colorOf(bar.querySelector("i b"))}"/>
      <text x="${left + share * room + 10}" y="${top + 16}" fill="${ink}">${bar.querySelector("em").textContent}</text>`;
  });
  return { height: HEAD + bars.length * LINE + EDGE, content: html`${text}` };
}

export function chartPicture(panel, title) {
  const page = getComputedStyle(document.documentElement);
  const [ink, ground] = [page.getPropertyValue("--text").trim(), page.getPropertyValue("--surface-1").trim()];
  const drawing = panel.querySelector("svg.plot, .donut svg");
  const legend = legendRows(panel);
  const rows = Math.ceil(legend.length / 3);
  let body;
  if (drawing) {
    const [, , width, height] = drawing.getAttribute("viewBox").split(" ").map(Number);
    const isRound = !drawing.classList.contains("plot");
    const scale = (isRound ? 420 : WIDTH - EDGE * 2) / width;
    const look = withLook(drawing);
    Object.entries({ x: isRound ? (WIDTH - 420) / 2 : EDGE, y: HEAD + rows * LINE, width: width * scale, height: height * scale })
      .forEach(([name, value]) => look.setAttribute(name, value));
    body = { height: HEAD + rows * LINE + height * scale + EDGE, content: raw(new XMLSerializer().serializeToString(look)) };
  } else if (panel.querySelector(".hbar")) {
    body = barsPicture(panel, ink);
  } else {
    body = { height: 260, content: html`<text x="${EDGE}" y="180" font-size="96" font-weight="700"
      fill="${ink}">${panel.querySelector(".bignumber")?.textContent || ""}</text>` };
  }
  const names = drawing ? legend.map((entry, index) => html`<rect x="${EDGE + (index % 3) * 310}" y="${HEAD - 18
    + Math.floor(index / 3) * LINE}" width="14" height="14" rx="3"
    fill="${entry.color}"/><text x="${EDGE + 22 + (index % 3) * 310}" y="${HEAD - 5
      + Math.floor(index / 3) * LINE}" fill="${ink}">${entry.title}</text>`) : "";
  return { width: WIDTH, height: Math.ceil(body.height),
    text: html`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${Math.ceil(body.height)}"
    font-family="Segoe UI, Arial, sans-serif" font-size="17"><rect width="100%" height="100%" fill="${ground}"/>
    <text x="${EDGE}" y="44" font-size="26" font-weight="700" fill="${ink}">${title}</text>${names}${body.content}</svg>`.text };
}

export async function pngOf({ width, height, text }) {
  const picture = new Image();
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  await picture.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: width * 2, height: height * 2 });
  canvas.getContext("2d").drawImage(picture, 0, 0, width * 2, height * 2);
  return new Promise(resolve => canvas.toBlob(resolve, "image/png"));
}
