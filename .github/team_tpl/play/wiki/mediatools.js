// What can be done with a picture, a film, a sound or a file on a page (spec WK-05, block B1 «Файлы»): words under it and for those who do
// not see it, the cut and the shape, where it leads, another file in its place, saving, a tab of its own, a remark about one place of it.
import { fileLink } from "./api.js";
import { chooseFiles, formDialog, line } from "./asks.js";
import { pictureIn } from "./blockview.js";
import { button, icon, make, openMenu, toast } from "./dom.js";
import { bodyOf, captionWords, fileOf, readCrop } from "./mediaview.js";
import { pictureOf } from "./render.js";
import { problemText, relativePath } from "./state.js";

const SHAPES = { "": "Как есть", round: "Скруглённые углы", circle: "Круг" };
const FILE_WIDGETS = ["video", "audio", "file"];
const LEAST_CUT = 5;
const PLACE = /^Место (\d{1,3}) %, (\d{1,3}) %$/;
export const placeWords = (left, top) => `Место ${Math.round(left)} %, ${Math.round(top)} %`;
export function readPlace(quote) {
  const match = String(quote || "").match(PLACE);
  return match ? { left: Number(match[1]), top: Number(match[2]) } : null;
}

const cleanWords = words => words.replace(/[[\]"\n]/g, "").trim();
const writeTarget = target => (/[\s()]/.test(target) ? `<${target}>` : target);
const writePicture = ({ alt, target, title }) => `![${cleanWords(alt)}](${writeTarget(target)}${title ? ` "${cleanWords(title)}"` : ""})`;

// options: { path, canEdit(), canComment(), context(), upload(file), pickPage(title), commentPlace(row, quote), saveFile(id, name) }
export function addMedia(editor, options) {
  const { view } = editor;
  const set = (row, changes, fields = {}) => view.change(row, { ...fields,
    attributes: Object.fromEntries(Object.entries({ ...row.attributes, ...changes }).filter(([, value]) => value)) }, { isRedrawn: true });

  // { target, id, name, token } of a picture or of a block with a file; null for everything else.
  function mediaOf(row) {
    const token = pictureIn(row);
    const isFile = row.kind === "widget" && FILE_WIDGETS.includes(row.name);
    if (!token && !isFile) {
      return null;
    }
    const [first = ""] = isFile ? bodyOf(row).plain : [];
    const link = first.match(/^\[([^\]]*)\]\(<?(.*?)>?\)$/);
    const target = token ? token.target : link?.[2] || first;
    return { token, target, id: fileOf(target, options.context()), name: link?.[1]
      || decodeURIComponent(target.split("/").pop() || "Файл") };
  }

  // ---------------- words ----------------
  function wordsDialog(row, token) {
    const under = make("input", { "aria-label": "Подпись", value: captionWords(row, token) });
    const about = make("textarea", { rows: "3", "aria-label": "Описание", value: token.alt, data: { role: "picture-about" } });
    formDialog("Подпись и описание", [line("Подпись под картинкой", under),
      line("Описание для тех, кто её не видит", about, "Что на картинке. Его читают вслух программы для незрячих и агенты")], "Готово",
      () =>
      set(row, { caption: "" }, { value: writePicture({ ...token, alt: about.value, title: under.value.trim() }) }));
  }

  function captionDialog(row) {
    const { lines, pairs } = bodyOf(row);
    const under = make("input", { "aria-label": "Подпись", value: pairs.caption || "" });
    formDialog("Подпись", [line("Подпись", under)], "Готово", () => {
      const words = under.value.replace(/\n/g, " ").trim();
      const rest = lines.filter(entry => entry.trim() && !/^caption:/.test(entry.trim()));
      view.change(row, { value: [...rest, words ? `caption: ${words}` : ""].filter(Boolean).join("\n") }, { isRedrawn: true });
    });
  }

  // ---------------- the cut and the shape ----------------
  function cropDialog(row, token) {
    let [left, top, wide, tall] = readCrop(row.attributes.crop) || [0, 0, 100, 100];
    let shape = row.attributes.shape || "";
    const picture = pictureOf(token.target, token.alt, options.context());
    const box = make("div", { class: "crop-box", tabindex: "0", role: "group",
      "aria-label": "Что останется. Стрелки двигают, с Shift меняют размер" });
    const area = make("div", { class: "crop-area" }, picture, box);
    const show = () => {
      Object.assign(box.style, { left: `${left}%`, top: `${top}%`, width: `${wide}%`, height: `${tall}%` });
      box.className = `crop-box ${shape ? `is-${shape}` : ""}`;
    };
    const keep = (value, least, most) => Math.min(most, Math.max(least, value));
    // side: "" carries the box, letters l r t b pull its edges.
    const pull = (from, side, moveX, moveY) => {
      if (!side) {
        left = keep(from.left + moveX, 0, 100 - from.wide);
        top = keep(from.top + moveY, 0, 100 - from.tall);
      }
      if (side.includes("l")) {
        left = keep(from.left + moveX, 0, from.left + from.wide - LEAST_CUT);
        wide = from.left + from.wide - left;
      }
      if (side.includes("r")) {
        wide = keep(from.wide + moveX, LEAST_CUT, 100 - from.left);
      }
      if (side.includes("t")) {
        top = keep(from.top + moveY, 0, from.top + from.tall - LEAST_CUT);
        tall = from.top + from.tall - top;
      }
      if (side.includes("b")) {
        tall = keep(from.tall + moveY, LEAST_CUT, 100 - from.top);
      }
      if (shape === "circle" && side) {
        squareUp();
      }
      show();
    };
    // A circle is as wide as it is high, in dots of the picture and not in its percents.
    function squareUp() {
      const area = picture.getBoundingClientRect();
      const side = Math.min(wide * area.width, tall * area.height);
      wide = side / area.width;
      tall = side / area.height;
    }
    box.addEventListener("pointerdown", start => {
      start.preventDefault();
      box.setPointerCapture(start.pointerId);
      const from = { left, top, wide, tall };
      const side = start.target.dataset.side || "";
      const whole = area.getBoundingClientRect();
      box.onpointermove = event => pull(from, side, (event.clientX - start.clientX) / whole.width * 100,
        (event.clientY - start.clientY) / whole.height * 100);
      box.onpointerup = () => {
        box.onpointermove = null;
      };
    });
    box.addEventListener("keydown", event => {
      const [moveX, moveY] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] || [];
      if (moveX !== undefined) {
        event.preventDefault();
        pull({ left, top, wide, tall }, event.shiftKey ? "rb" : "", moveX, moveY);
      }
    });
    box.append(...["lt", "rt", "lb", "rb", "l", "r", "t", "b"].map(side => make("i", { class: `crop-corner at-${side}`, data: { side } })));
    show();
    const shapes = make("div", { class: "crop-shapes", role: "group", "aria-label": "Форма" },
      Object.entries(SHAPES).map(([value, label]) =>
      button(label, event => {
        shape = value;
        if (shape === "circle") {
          squareUp();
        }
        event.currentTarget.parentElement.querySelectorAll("button").forEach(
          other => other.setAttribute("aria-pressed", String(other === event.currentTarget)));
        show();
      }, { class: "quiet small", "aria-pressed": String(value === shape), data: { role: `shape-${value || "none"}` } })));
    const numbers = () => [left, top, wide, tall].map(value => Math.round(value * 100) / 100);
    formDialog("Обрезать картинку",
      [area, shapes, make("p", { class: "soft", text: "Файл остаётся целым: обрезку можно поменять или убрать" })], "Готово", () =>
      set(row, { crop: numbers().every((value, index) => value === [0, 0, 100, 100][index]) ? "" : numbers().join(","), shape }),
    { wide: true, extra: button("Целиком", () => {
      [left, top, wide, tall] = [0, 0, 100, 100];
      show();
    }, { class: "quiet", data: { role: "crop-whole" } }) });
  }

  // ---------------- where a picture leads ----------------
  function linkDialog(row) {
    const field = make("input", { "aria-label": "Куда ведёт картинка", placeholder: "https://… или страница",
      value: decodeURI(row.attributes.link || "") });
    formDialog("Куда ведёт картинка", [line("Адрес или страница", field, "Пусто: картинка снова открывается крупно")], "Готово", () => {
      const goal = field.value.trim();
      if (goal && !/^https?:\/\/\S+$/i.test(goal) && !/\.md(#.*)?$/i.test(goal)) {
        throw new Error("Нужен адрес https://… или страница: выберите её кнопкой");
      }
      set(row, { link: goal ? encodeURI(decodeURI(goal)).replace(/[<>]/g, "") : "" });
    }, { extra: button("Выбрать страницу", async () => {
      const page = await options.pickPage("Куда ведёт картинка?");
      if (page) {
        field.value = relativePath(options.path, page.path);
      }
    }, { class: "quiet", data: { role: "link-page" } }) });
  }

  // ---------------- another file in its place ----------------
  const ACCEPT = { video: "video/*", audio: "audio/*", file: "" };
  function replaceFile(row, media) {
    chooseFiles(media.token ? "image/*" : ACCEPT[row.name], false, async ([file]) => {
      toast("Загружаю…");
      try {
        const saved = await options.upload(file);
        if (!editor.allRows().includes(row)) {
          return;
        }
        if (media.token) {
          if (!saved.isImage) {
            throw new Error("Это не картинка: выберите другой файл");
          }
          view.change(row, { value: writePicture({ ...media.token, target: saved.target }) }, { isRedrawn: true });
        } else {
          const { lines } = bodyOf(row);
          const at = lines.findIndex(entry => entry.trim() && !/^(caption|title):/.test(entry.trim()));
          lines[Math.max(0, at)] = row.name === "file" ? `[${cleanWords(file.name)}](${writeTarget(saved.target)})` : saved.target;
          view.change(row, { value: lines.join("\n") }, { isRedrawn: true });
        }
        toast("Файл заменён, подпись и размер остались");
      } catch (error) {
        toast(problemText(error));
      }
    });
  }

  // The tab opens at the press and gets its address a moment later: a browser refuses tabs that nobody pressed for.
  async function openTab(media) {
    const tab = open("", "_blank");
    try {
      const { address } = await fileLink(media.id);
      if (tab) {
        tab.opener = null;
        tab.location.replace(address);
      }
    } catch (error) {
      tab?.close();
      toast(problemText(error));
    }
  }

  // ---------------- a remark about one place ----------------
  function choosePlace(row) {
    const frame = row.element.querySelector(".picture-frame");
    // The place is counted on the whole picture: after another cut the remark still points to the same thing.
    const picture = frame.querySelector("img");
    frame.classList.add("is-placing");
    const note = make(
      "p", { class: "place-note", role: "status", text: "Нажмите на то место картинки, о котором говорите. Esc: не нужно" });
    frame.append(note);
    const stop = () => {
      frame.classList.remove("is-placing");
      note.remove();
      document.removeEventListener("click", press, true);
      document.removeEventListener("keydown", onKey, true);
    };
    function press(event) {
      event.preventDefault();
      event.stopPropagation();
      const area = picture.getBoundingClientRect();
      const [left, top] = [(event.clientX - area.left) / area.width * 100, (event.clientY - area.top) / area.height * 100];
      stop();
      if (left >= 0 && left <= 100 && top >= 0 && top <= 100) {
        options.commentPlace(row, placeWords(left, top));
      }
    }
    function onKey(event) {
      if (event.key === "Escape") {
        event.stopPropagation();
        stop();
      }
    }
    setTimeout(() => document.addEventListener("click", press, true));
    document.addEventListener("keydown", onKey, true);
  }

  // ---------------- menus ----------------
  function placeEntries(row) {
    const { width, align } = row.attributes || {};
    return [...[["left", "Слева"], ["center", "По центру"], ["right", "Справа"]].map(([value, label]) => (
      { label, isActive: (align || "left") === value,
      role: `align-${value}`, run: () => set(row, { align: value === "left" ? "" : value }) })),
    ...[25, 50, 75, 100].map(value => ({ label: `Ширина ${value} %`, isActive: Number(width || 100) === value, role: `width-${value}`,
      run: () => set(row, { width: value === 100 ? "" : String(value) }) }))];
  }

  function menuOf(row, media, anchor) {
    const mayEdit = options.canEdit();
    const isPdf = row.name === "file" && /\.pdf$/i.test(media.target);
    return [
      mayEdit && media.token ? { label: "Подпись и описание…", icon: "text", role: "media-words",
        run: () => wordsDialog(row, media.token) } : null,
      mayEdit && !media.token ? { label: "Подпись…", icon: "text", role: "media-caption", run: () => captionDialog(row) } : null,
      mayEdit && media.token && media.id ? { label: "Обрезать и форма…", icon: "image", role: "media-crop",
      run: () => cropDialog(row, media.token) } : null,
      mayEdit && media.token ? { label: "Куда ведёт…", icon: "link", role: "media-link", run: () => linkDialog(row) } : null,
      mayEdit && (media.token || row.name === "video") ? { label: "Место и ширина…", icon: "columns", role: "media-place",
        run: () => openMenu(anchor, placeEntries(row), { label: "Место и ширина" }) } : null,
      mayEdit && isPdf ? { label: row.attributes?.large ? "Показать строкой" : "Показать на странице", icon: "eye", role: "pdf-look",
        run: () => set(row, { large: !row.attributes?.large }) } : null,
      mayEdit ? { label: "Заменить файл…", icon: "sync", role: "media-replace", run: () => replaceFile(row, media) } : null,
      media.id ? { label: "Скачать", icon: "download", role: "media-save", run: () => options.saveFile(media.id, media.name) } : null,
      media.id ? { label: "Открыть в новой вкладке", icon: "globe", role: "media-tab", run: () => openTab(media) } : null,
      media.token && media.id && options.canComment() ? { label: "Обсудить место на картинке", icon: "comment", role: "media-comment",
        run: () => choosePlace(row) } : null,
    ].filter(Boolean);
  }

  editor.captionDialog = wordsDialog;
  editor.mediaMenu = (row, anchor) => {
    const media = mediaOf(row);
    if (media) {
      openMenu(anchor, menuOf(row, media, anchor), { label: media.token ? "Картинка" : "Файл" });
    }
  };
  // One line in the menu of a block: everything about a file stands behind it.
  editor.mediaEntries = (row, anchor) => {
    const media = mediaOf(row);
    return media
      ? [{ label: media.token ? "Картинка…" : "Файл…", icon: media.token
      ? "image" : "file", role: "media", run: () => editor.mediaMenu(row, anchor) }] : [];
  };
  return { mediaOf };
}

// Pins of remarks on a picture. list: [{ comment, onOpen }]
export function showPins(row, list) {
  row.element.querySelectorAll(".picture-pin").forEach(pin => pin.remove());
  const frame = row.element.querySelector(".picture-frame");
  const [cutLeft, cutTop, cutWide, cutTall] = readCrop(row.attributes.crop) || [0, 0, 100, 100];
  list.forEach(({ comment, onOpen }, index) => {
    const whole = readPlace(comment.quote);
    const place = { left: (whole.left - cutLeft) / cutWide * 100, top: (whole.top - cutTop) / cutTall * 100 };
    if (Math.min(place.left, place.top) < 0 || Math.max(place.left, place.top) > 100) {
      return;   // cut away: the remark still stands beside the block
    }
    const pin = make("button", { type: "button", class: "picture-pin", "aria-label": `Замечание ${index + 1}: ${comment.text.slice(0, 60)}`,
      onclick: onOpen },
      icon("comment"));
    pin.style.left = `${place.left}%`;
    pin.style.top = `${place.top}%`;
    frame?.append(pin);
  });
}
