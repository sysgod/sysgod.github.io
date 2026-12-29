// Files of a record (block W): pictures, video, links kept as files, the cover, remarks on a place of a picture and of a page of a PDF. A remark may
// become a subtask at once.
import { html, icon } from "tracker/base";
import { api, attempt, canEdit, fileUrl, personName, state, upload } from "tracker/api";
import { ask, askSure } from "tracker/dialogs";
import { cardNow, openCard } from "tracker/card";

const isPicture = file => /^image\/(png|jpeg|webp|gif)$/.test(file.type);
const isPdf = file => file.type === "application/pdf";
const LINK_KINDS = [[/figma\.com/, "макет"], [/docs\.google\.com\/spreadsheets/, "таблица"], [/docs\.google\.com|notion\.so/, "документ"], [/drive\.google|dropbox/, "диск"], [/youtu\.?be|vimeo|loom/, "видео"],
  [/github|gitlab/, "код"], [/play\.google|apps\.apple/, "магазин"]];
export const kindOfLink = url => LINK_KINDS.find(([sign]) => sign.test(url))?.[1] || "ссылка";
const bigness = size => size >= 1048576 ? `${(size / 1048576).toFixed(1).replace(".", ",")} МБ` : `${Math.max(1, Math.round(size / 1024))} КБ`;

export function filesBlock({ files, links = [], item }) {
  const thumb = file => isPicture(file) ? html`<button type="button" class="thumb" data-view="${file.id}" aria-label="Открыть ${file.name}"><img data-file="${file.id}" alt="${file.name}"></button>`
    : isPdf(file) ? html`<button type="button" class="thumb plain" data-view-pdf="${file.id}" aria-label="Открыть ${file.name}">PDF</button>`
      : html`<button type="button" class="thumb plain" ${/^video/.test(file.type) ? html`data-play="${file.id}" aria-label="Смотреть ${file.name}"` : html`data-download="${file.id}" data-name="${file.name}" aria-label="Скачать ${file.name}"`}>${
        /^video/.test(file.type) ? "▶" : icon("clip", 26)}</button>`;
  return html`<section><h3>Файлы</h3><div class="files">${files.map(file => html`<figure class="file ${file.role || ""}">${thumb(file)}
    <figcaption title="${file.original || file.name}, ${bigness(file.size)}">${item.cover === file.id ? "★ " : ""}${file.role === "result" ? "Codex: " : ""}${file.name}</figcaption>
    ${canEdit() ? html`<button type="button" class="remove" data-remove-file="${file.id}" aria-label="Убрать ${file.name}">✕</button>` : ""}</figure>`)}
    ${state.start.features_off?.includes("files") ? "" : html`<label class="thumb add">${icon("plus", 24)}<span>Файл или Ctrl+V</span><input type="file" multiple hidden id="files"></label>`}</div>
    ${links.map(link => html`<div class="linkline wk-filelink">${icon("link", 16)}<a href="${link.url}" target="_blank" rel="noopener noreferrer">${link.title}</a><span class="muted">${kindOfLink(link.url)}</span>
      ${canEdit() ? html`<button type="button" class="ghost small" data-drop-link="${link.id}" aria-label="Убрать ссылку ${link.title}">✕</button>` : ""}</div>`)}
    ${canEdit() && state.start.has_work ? html`<button type="button" class="ghost small" data-card="link-add">${icon("link", 14)} Приложить ссылку</button>` : ""}
    <div id="progress" class="muted"></div></section>`;
}

const again = () => openCard(cardNow().item.code, { quiet: true });
const pinsOf = (fileId, page = 0) => cardNow().comments.filter(comment => comment.file === fileId && (comment.page || 0) === page);
const pinMarks = (pins, chosen) => pins.map((pin, index) => html`<i class="pin ${pin.id === chosen ? "on" : ""}" style="left:${pin.x * 100}%;top:${pin.y * 100}%" title="${personName(pin.author)}: ${pin.text}">${index + 1}</i>`);

// A remark to a place: words under the record, and a subtask when it is work for somebody.
async function askRemark(file, place) {
  const { code, project } = cardNow().item;
  const values = await ask({ title: "Замечание к этому месту", button: "Отправить", fields: [{ name: "text", title: "Что здесь не так", type: "area", required: true },
    ...(canEdit() ? [{ name: "task", title: "Сделать подзадачей", type: "flag" }, { name: "assignee", title: "Кому", options: [["", "никому"], ...state.start.people.filter(person => person.active).map(person => [person.id, person.name])] }] : [])] });
  if (!values) {
    return false;
  }
  const made = values.task ? await api("add", { type: "task", title: values.text.split("\n")[0].slice(0, 100), parent: code, ...(project ? { project } : {}), ...(values.assignee ? { assignee: values.assignee } : {}),
    body: `Замечание к картинке в ${code}${place.page ? `, страница ${place.page}` : ""}.\n${values.text}` }) : null;
  await api("comment", { code, text: made ? `${values.text}\nПодзадача ${made.item.code}` : values.text, file, ...place });
  return true;
}

const placeIn = (event, box) => ({ x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });

function openWindow(content) {
  const window_ = document.createElement("dialog");
  window_.className = "viewer";
  window_.innerHTML = content.text;
  window_.addEventListener("close", () => window_.remove());
  document.body.append(window_);
  window_.showModal();
  return window_;
}

const closeButton = html`<button type="button" class="ghost icon" data-shut aria-label="Закрыть">${icon("close")}</button>`;

export async function viewPicture(id, chosen = 0) {
  if (cardNow()?.files.some(file => file.id === id && isPdf(file))) {
    await viewPdf(id, chosen);
    return;
  }
  const url = await attempt(() => fileUrl(id));
  if (!url) {
    return;
  }
  const pictures = (cardNow()?.files || []).filter(isPicture).map(file => file.id);
  const next = step => pictures[(pictures.indexOf(id) + step + pictures.length) % pictures.length];
  const window_ = openWindow(html`<div class="stage"><img src="${url}" alt="">${pinMarks(pinsOf(id), chosen)}</div><p class="viewhint">Нажми на место картинки, чтобы написать замечание к нему</p>${closeButton}`);
  window_.addEventListener("keydown", event => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (step && pictures.length > 1) {
      window_.close();
      viewPicture(next(step));
    }
  });
  window_.addEventListener("click", async event => {
    const picture = window_.querySelector("img");
    if (event.target !== picture) {
      if (!event.target.closest(".pin")) {
        window_.close();
      }
    } else if (await attempt(() => askRemark(id, placeIn(event, picture.getBoundingClientRect())))) {
      window_.close();
      await again();
      viewPicture(id);
    }
  });
}

// The browser draws the page of the PDF, a clear sheet over it takes the press: the place is kept as a part of the page, with its number.
export async function viewPdf(id, chosen = 0) {
  const url = await attempt(() => fileUrl(id));
  if (!url) {
    return;
  }
  const isShown = navigator.pdfViewerEnabled !== false;
  let page = cardNow().comments.find(comment => comment.id === chosen)?.page || 1;
  const window_ = openWindow(html`<div class="wk-pdf"><div class="wk-pdfbar"><button type="button" class="ghost" data-page="-1" aria-label="Прошлая страница">‹</button><b id="wk-page"></b>
    <button type="button" class="ghost" data-page="1" aria-label="Следующая страница">›</button><a class="ghost" href="${url}" download="${cardNow().files.find(file => file.id === id).name}">Скачать</a></div>
    <div class="stage wk-sheet"></div><div class="wk-pdfwords"></div></div>${closeButton}`);
  const draw = () => {
    const pins = pinsOf(id, page);
    window_.querySelector("#wk-page").textContent = `Страница ${page}`;
    window_.querySelector(".wk-sheet").innerHTML = html`${isShown ? html`<iframe src="${url}#page=${page}&toolbar=0&navpanes=0&view=Fit" title="Страница ${page}"></iframe>`
      : html`<p class="muted">Этот браузер не показывает PDF внутри страницы: скачай файл. Замечания к странице видны ниже, новое ставится нажатием сюда.</p>`}<div class="wk-glass"></div>${pinMarks(pins, chosen)}`.text;
    window_.querySelector(".wk-pdfwords").innerHTML = html`${pins.length ? pins.map((pin, index) => html`<p><b>${index + 1}.</b> ${personName(pin.author)}: ${pin.text}</p>`)
      : html`<p class="muted">Нажми на место страницы, чтобы написать замечание к нему.</p>`}`.text;
  };
  draw();
  window_.addEventListener("click", async event => {
    const step = event.target.closest("[data-page]");
    if (step) {
      page = Math.max(1, page + Number(step.dataset.page));
      draw();
    } else if (event.target.closest("[data-shut]") || event.target === window_) {
      window_.close();
    } else if (event.target.matches(".wk-glass")) {
      const place = placeIn(event, event.target.getBoundingClientRect());
      if (await attempt(() => askRemark(id, { ...place, page }))) {
        await again();
        draw();
      }
    }
  });
}

export async function playVideo(id) {
  const url = await attempt(() => fileUrl(id));
  if (url) {
    const window_ = openWindow(html`<video src="${url}" controls autoplay playsinline></video>${closeButton}`);
    window_.addEventListener("click", event => !event.target.closest("video") && window_.close());
  }
}

export const FILE_CARD_ACTIONS = {
  async "link-add"() {
    const values = await ask({ title: "Приложить ссылку", button: "Приложить", fields: [{ name: "url", title: "Адрес", required: true, value: "https://" }, { name: "title", title: "Название" }] });
    if (values) {
      await api("item_link_add", { code: cardNow().item.code, url: values.url, ...(values.title ? { title: values.title } : {}) });
      await again();
    }
  },
  async cover() {
    const { item, files } = cardNow();
    const pictures = files.filter(isPicture);
    const values = await ask({ title: "Обложка карточки", fields: [{ name: "cover", title: "Что показать на доске", value: item.cover_mode || item.cover || "last",
      options: [["last", "последнюю картинку"], ["none", "ничего"], ...pictures.map(file => [file.id, file.name])] }] });
    if (values) {
      await api("cover_set", { code: item.code, cover: values.cover });
      window.dispatchEvent(new CustomEvent("tracker:changed"));
      await again();
    }
  },
};

export function fileClick({ dataset }) {
  if (dataset.viewPdf) {
    viewPdf(dataset.viewPdf);
  } else if (dataset.play) {
    playVideo(dataset.play);
  } else if (dataset.dropLink) {
    attempt(async () => {
      if (await askSure("Убрать ссылку?", "Сама страница останется на месте.", "Убрать")) {
        await api("item_link_remove", { code: cardNow().item.code, id: Number(dataset.dropLink) });
        await again();
      }
    });
  } else {
    return false;
  }
  return true;
}

// Pictures put into the words or the text of a record lie among its files.
export const keepInItem = box => {
  const code = box.closest(".card") && cardNow()?.item.code;
  return code ? file => upload(code, file) : undefined;
};
