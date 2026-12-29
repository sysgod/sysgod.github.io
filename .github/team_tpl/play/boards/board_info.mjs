// The window "О доске": what is on it, whose it is, who sees it, and its cover in the list. The same on a phone and on a computer.
import { detailsPart } from "./board_windows.mjs";
import { call, isGuest, readPicture, uploadPicture } from "./api.mjs";
import { element, fullTime, openDialog, pickFiles, toast } from "./dom.mjs";
import { openAccess } from "./manage.mjs";

const covers = new Map();

// The picture comes with the token, so it is loaded by hand; one address per file for the life of the page.
export function coverNode(file) {
  const image = element("img", { class: "preview cover", alt: "", loading: "lazy", "data-cover": file });
  if (!covers.has(file)) {
    covers.set(file, readPicture(file).then(blob => URL.createObjectURL(blob)));
  }
  covers.get(file).then(address => {
    image.src = address;
  }).catch(() => {
    covers.delete(file);
    image.classList.add("lost");
  });
  return image;
}

const row = (name, value) => (value ? [element("dt", {}, name), element("dd", {}, value)] : []);

function coverPart(boardId, info, refresh, pictures) {
  const canChange = ["edit", "manage"].includes(info.level) && !isGuest();
  const save = async file => {
    try {
      await call("board_cover", { board: boardId, file });
      await refresh();
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  };
  const load = async () => {
    const [chosen] = await pickFiles("image/png,image/jpeg,image/webp,image/gif");
    if (chosen) {
      try {
        const { file } = await uploadPicture(boardId, chosen);
        await save(file);
      } catch (error) {
        toast(error.message, { isBad: true });
      }
    }
  };
  if (!info.cover && !canChange) {
    return null;
  }
  return element("section", { class: "coverpart" }, element("h3", {}, "Обложка"),
    info.cover ? coverNode(info.cover) : element("p", { class: "muted" }, "Сейчас в списке видна сама доска."),
    canChange ? element("div", { class: "actions" },
      element("button", { type: "button", class: "ghost", "data-action": "cover-load", onclick: load }, "Картинка с устройства"),
      info.cover ? element("button", { type: "button", class: "ghost", "data-action": "cover-off", onclick: () => save("") }, "Убрать")
        : null) : null,
    canChange && pictures.length ? element("div", { class: "coverchoice" }, pictures.slice(0, 12).map(picture => element("button",
      { type: "button", "data-choose": picture.file, "aria-label": `Сделать обложкой: ${picture.alt || picture.name || "картинка"}`,
        onclick: () => save(picture.file) }, coverNode(picture.file)))) : null);
}

export function openBoardInfo(boardId, { pictures = [], onTheme, onChange } = {}) {
  const box = element("div", { class: "boardinfo" }, element("p", { class: "muted" }, "Смотрю…"));
  const refresh = async () => {
    const info = await call("board_info", { board: boardId });
    const kinds = info.kinds.map(({ label, count }) => `${label} ${count}`).join(", ");
    box.replaceChildren(...[element("h3", { class: "infotitle" }, info.title), element("dl", {},
      row("Проект", [info.project, info.folder].filter(Boolean).join(" / ")), row("Владелец", info.owner_name || "пока никто"),
      row("Создана", fullTime(info.created)), row("Изменена", `${fullTime(info.updated)}${info.updated_by ? `, ${info.updated_by}` : ""}`),
      row("На доске", info.objects ? `${info.objects}: ${kinds}` : "пусто"), row("Открытых вопросов", String(info.questions)),
      row("Кому открыта", info.team_label && `${info.team_label}${info.shared ? ", есть ссылка для гостей" : ""}`),
      row("Вы", info.level_label)),
    isGuest() ? null : element("div", { class: "actions" }, element("button",
      { type: "button", class: "ghost", "data-action": "info-access",
      onclick: () => openAccess(boardId, refresh) }, "Доступ")), detailsPart(boardId, { info, onTheme, onChange }), coverPart(boardId, info, refresh, pictures)].filter(Boolean));
  };
  openDialog("О доске", box);
  refresh().catch(error => box.replaceChildren(element("p", { class: "problem", role: "alert" }, error.message)));
}
