// Pictures, films, sound and files as they stand on a page (spec WK-05, block B1 «Файлы»): cut and shaped pictures, players, a PDF that is
// read on the page, sizes pulled by the edge. What their menus do is in mediatools.js.
import { fileAddress, playAddress } from "./api.js";
import { icon, iconButton, make, openDialog } from "./dom.js";
import { inlineTokens, resolveTarget, widgetBody } from "./markdown.js";
import { isWebAddress, pageAddress, pictureOf } from "./render.js";

const LEAST_SHARE = 10;
const LEAST_HEIGHT = 120;
const MOST_HEIGHT = 1600;
const PDF_HEIGHT = 560;
export const bodyOf = row => widgetBody(`\`\`\`x\n${row.value}\n\`\`\``);
export const emptyBox = (iconName, text) => make("div", { class: "widget-empty" }, icon(iconName), make("span", { text }));
export const captionOf = text => (text ? make("figcaption", { text }) : null);

export function fileOf(target, context) {
  const resolved = resolveTarget(target.replace(/^!?\[[^\]]*\]\((.*)\)$/, "$1"), context.path);
  return resolved && context.images?.[resolved.path.toLowerCase()];
}

// ---------------- the size pulled by the edge ----------------
// A mouse or a finger pulls; arrows do the same for the keyboard. isTall: the lower edge gives the height, otherwise the side gives the
// width.
function makeGrip(label, { isTall = false, now, show, done }) {
  const grip = make("div", { class: isTall ? "size-grip is-tall" : "size-grip", role: "slider", tabindex: "0", title: label,
    "aria-label": label,
    "aria-orientation": isTall ? "vertical" : "horizontal", data: { role: isTall ? "height-grip" : "width-grip" } });
  grip.addEventListener("pointerdown", start => {
    start.preventDefault();
    start.stopPropagation();
    grip.setPointerCapture(start.pointerId);
    const from = now();
    let value = from.value;
    // A frame of another site would swallow the pointer.
    document.body.classList.add("is-sizing");
    grip.onpointermove = event => {
      value = from.at(isTall ? event.clientY - start.clientY : event.clientX - start.clientX);
      show(value);
    };
    grip.onpointerup = grip.onpointercancel = () => {
      grip.onpointermove = grip.onpointerup = grip.onpointercancel = null;
      document.body.classList.remove("is-sizing");
      done(value);
    };
  });
  grip.addEventListener("keydown", event => {
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (step) {
      event.preventDefault();
      event.stopPropagation();
      done(now().at(step * (isTall ? 20 : now().step)));
    }
  });
  return grip;
}

function widthGrip(frame, onDone) {
  const whole = () => frame.parentElement.getBoundingClientRect().width;
  return makeGrip("Ширина: потяните за край", {
    now: () => {
      const from = frame.getBoundingClientRect().width;
      return { value: Math.round(from / whole() * 100), step: whole() * 0.05,
        at: moved => Math.round(Math.min(100, Math.max(LEAST_SHARE, (from + moved) / whole() * 100))) };
    },
    show: share => {
      frame.style.width = `${share}%`;
    },
    done: share => onDone(share >= 98 ? "" : String(share)) });
}

const heightGrip = (box, onDone) => makeGrip("Высота: потяните за нижний край", { isTall: true,
  now: () => {
    const from = box.getBoundingClientRect().height;
    return { value: Math.round(from), at: moved => Math.round(Math.min(MOST_HEIGHT, Math.max(LEAST_HEIGHT, from + moved))) };
  },
  show: height => {
    box.style.height = `${height}px`;
  },
  done: height => onDone(String(height)) });

// The frame around a film, a site or a PDF. tall: the element inside that has a height of its own to pull.
export function sizedBox(row, host, inside, { tall = null } = {}) {
  const { width, height, align } = row.attributes || {};
  const frame = make("div", { class: "sized" }, inside);
  if (width) {
    frame.style.width = `${Math.min(100, Number(width))}%`;
  }
  if (tall && height) {
    tall.style.height = `${Math.min(MOST_HEIGHT, Math.max(LEAST_HEIGHT, Number(height)))}px`;
  }
  if (host.canEdit() && host.changeRow) {
    const set = changes =>
      host.changeRow(
      row, { attributes: Object.fromEntries(Object.entries({ ...row.attributes, ...changes }).filter(([, value]) => value)) });
    frame.append(widthGrip(frame, value => {
      frame.style.width = value ? `${value}%` : "";
      set({ width: value });
    }));
    if (tall) {
      frame.append(heightGrip(tall, value => {
        tall.style.height = `${value}px`;
        set({ height: value });
      }));
    }
  }
  return make("div", { class: `sized-place at-${align || "left"}` }, frame);
}

// ---------------- pictures ----------------
export const readCrop = text => {
  const parts = String(text || "").split(",").map(Number);
  return parts.length === 4 && parts.every(Number.isFinite) && parts[2] >= 1 && parts[3] >= 1 && parts[0] + parts[2] <= 100.5
    && parts[1] + parts[3] <= 100.5
    ? parts : null;
};

// The picture with its cut and its shape. What is cut away stays in the file: the cut can be changed later.
export function shapedPicture(target, alt, { crop, shape } = {}, context) {
  const picture = pictureOf(target, alt, context);
  const cut = readCrop(crop);
  if (picture.nodeName !== "IMG" || (!cut && !shape)) {
    return picture;
  }
  const window = make("span", { class: `picture-cut ${shape ? `is-${shape}` : ""}` }, picture);
  if (cut) {
    const [left, top, wide, tall] = cut;
    window.classList.add("is-cut");
    picture.style.width = `${10000 / wide}%`;
    picture.style.left = `${-left * 100 / wide}%`;
    picture.style.top = `${-top * 100 / tall}%`;
    const place = () => {
      if (picture.naturalWidth) {
        window.style.aspectRatio = `${picture.naturalWidth * wide} / ${picture.naturalHeight * tall}`;
        window.style.width = `${Math.round(picture.naturalWidth * wide / 100)}px`;
      }
    };
    picture.addEventListener("load", place);
    place();
  }
  return window;
}

export function linkOfPicture(link, context) {
  if (isWebAddress(link)) {
    return { href: link, target: "_blank", rel: "noopener noreferrer", title: link };
  }
  const resolved = resolveTarget(link, context.path);
  const known = resolved && (resolved.path === context.path ? { path: context.path } : context.links?.[resolved.path.toLowerCase()]);
  return known ? { href: pageAddress(known.path, resolved.anchor), title: known.title || "" } : null;
}

export function openPicture(target, alt, context) {
  const body = make("div", { class: "dialog-body picture-window" }, pictureOf(target, alt, context));
  openDialog(alt || "Картинка", body, { wide: true });
}

// token: { target, alt, title }. The words under a picture are its title; older ones have only the mark "caption" and show the description.
export const captionWords = (row, token) => token.title || (row.attributes.caption ? token.alt : "");

export function drawPicture(row, view, token) {
  const { width, align, link } = row.attributes;
  const context = view.context();
  const picture = shapedPicture(token.target, token.alt, row.attributes, context);
  const goal = link ? linkOfPicture(link, context) : null;
  const frame = make("div", { class: "picture-frame", data: { alt: token.alt } }, goal
    ? make("a", { ...goal, class: "picture-link" }, picture) : picture);
  if (width) {
    frame.style.width = `${Math.min(100, Number(width))}%`;
  }
  if (!goal) {
    picture.addEventListener("click", event => {
      if (event.target.closest("img") && !frame.classList.contains("is-placing")) {
        openPicture(token.target, token.alt, context);
      }
    });
  }
  const words = captionWords(row, token);
  frame.append(make("div", { class: "picture-tools" },
    view.canEdit() ? iconButton("text", "Подпись и описание", () => view.captionDialog(row, token),
    { data: { role: "picture-words" } }) : null,
    iconButton("more", "Картинка: обрезать, заменить, скачать", event => view.mediaMenu(row, event.currentTarget),
    { data: { role: "media-menu" } })));
  if (view.canEdit()) {
    frame.append(widthGrip(frame, value => view.change(row, { attributes: { ...row.attributes, width: value } }, { isRedrawn: true })));
  }
  return make("figure", { class: `picture at-${align || "left"}` }, frame, words ? make("figcaption", { text: words }) : null);
}

export function drawGallery(row, host) {
  const pictures = bodyOf(row).lines.flatMap(line => inlineTokens(line.trim())).filter(token => token.kind === "image");
  return pictures.length ? make("div", { class: "picture-grid" },
    pictures.map(token => make("button", { type: "button", "aria-label": token.alt || "Картинка",
    onclick: () => openPicture(token.target, token.alt, host.context) }, pictureOf(token.target, token.alt, host.context))))
    : emptyBox("image", host.canEdit() ? "Картинок пока нет. Перенесите их сюда мышью" : "Картинок пока нет");
}

// ---------------- films and sound ----------------
// The address of a file lives for an hour: a film left on pause gets a new one and goes on from the same place.
export function filePlayer(id, isVideo) {
  const player = make(isVideo ? "video" : "audio", { controls: true, preload: "metadata", playsinline: true });
  let renewals = 0;
  // A file that does not play by its address is tried once more as a whole (a small one: a big one the service does not give so).
  const load = async (isWhole = false) => {
    const at = player.currentTime;
    player.src = isWhole ? await fileAddress(id) : await playAddress(id);
    if (at) {
      player.currentTime = at;
      player.play().catch(() => {});
    }
  };
  const give = () => player.replaceWith(emptyBox("warning", navigator.onLine ? "Браузер не играет этот файл. Его можно скачать в меню блока"
    : "Нет связи: файл не загрузился"));
  player.addEventListener("error", () => {
    renewals++;
    if (renewals > 2) {
      give();
    } else {
      load(!player.currentTime).catch(give);
    }
  });
  load().catch(give);
  return player;
}

export function drawFilm(row, host, id) {
  const { pairs } = bodyOf(row);
  const isVideo = row.name === "video";
  const player = filePlayer(id, isVideo);
  return make("figure", { class: "media" }, isVideo ? sizedBox(row, host, player) : player, captionOf(pairs.caption));
}

// ---------------- files ----------------
function pdfWindow(id, name) {
  const frame = make("iframe", { title: name, class: "pdf-window" });
  frame.style.height = `${PDF_HEIGHT}px`;
  playAddress(id).then(address => {
    frame.src = address;
  }).catch(() => frame.replaceWith(emptyBox("warning", "Файл не загрузился")));
  return frame;
}

export function drawFile(row, host) {
  const { plain: [target = ""], pairs } = bodyOf(row);
  const link = target.match(/^\[([^\]]*)\]\(<?(.*?)>?\)$/);
  const place = link?.[2] || target;
  const name = pairs.title || link?.[1] || decodeURIComponent(place.split("/").pop() || "");
  const id = fileOf(target, host.context);
  if (!id) {
    return emptyBox("file", target ? `Файла нет в вики: ${name}` : "Выберите файл");
  }
  const line = make("button", { type: "button", class: "file-row", onclick: () => host.saveFile(id, name) }, icon("file"),
    make("b", { text: name }),
    make("small", { text: "Скачать" }));
  const isPdf = /\.pdf$/i.test(place);
  if (isPdf && row.attributes?.large) {
    if (navigator.pdfViewerEnabled) {
      const window = pdfWindow(id, name);
      return make("figure", { class: "media" }, sizedBox(row, host, window, { tall: window }), captionOf(pairs.caption));
    }
    return make("figure", { class: "media" }, line,
      make("p", { class: "soft", text: "Этот браузер не показывает PDF на странице: файл откроется отдельно" }),
      captionOf(pairs.caption));
  }
  return pairs.caption ? make("figure", { class: "media" }, line, captionOf(pairs.caption)) : line;
}
