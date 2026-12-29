// Pictures and files of a board: drop, upload, open large, download, load.
import { BOARD_RULES, createObject, shortText } from "./shared/objects.mjs";
import { mayRead, TYPE_OF_ENDING } from "./shared/foreign_docs.mjs";
import { call, readPicture, uploadBlob } from "./api.mjs";
import { isReadable, openReader, uploadDocument } from "./file_reader.mjs";
import { openCrop } from "./crop_dialog.mjs";
import { middleCrop } from "./shared/picture_cut.mjs";
import { hostOf, isPictureFile, PICTURE_WIDTH, picturesIn, trackerPictures, uploadAll } from "./pictures.mjs";
import { confirmDialog, element, openDialog, pickFiles, saveFile, toast } from "./dom.mjs";
import { isTaken } from "./blocks.mjs";
import { fillFilmPlace, isFilm, isFilmPlace, openFilm, saveFilm, uploadFilm } from "./films.mjs";
import { readCanvasFile } from "./forms.mjs";
import { boardCard } from "./board_links.mjs";

const LINK_HEIGHT = 140;
const LENGTH_MS = 1500;
const KIND_BY_NAME = { mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", wav: "audio/wav",
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime",
  webm: "video/webm", pdf: "application/pdf", ...TYPE_OF_ENDING, psb: TYPE_OF_ENDING.psd };
export const FILE_KINDS = `image/*,.heic,.heif,.csv,${Object.keys(KIND_BY_NAME).map(name => `.${name}`).join(",")}`;

// Browsers name one kind in different ways (audio/x-m4a, audio/x-wav), so the end of the name decides.
function kindOfFile({ name, type }) {
  const kind = KIND_BY_NAME[name.split(".").pop().toLowerCase()];
  if (!kind) {
    throw new Error(`«${name}»: такие файлы на доску не кладём. Можно картинки и фото HEIC, звук, видео, PDF, Word, Excel, PowerPoint, файлы LibreOffice, RTF, Photoshop`);
  }
  return type === "audio/webm" ? type : kind;
}

function lengthOf(file) {
  const player = document.createElement("video");
  const address = URL.createObjectURL(file);
  return new Promise(resolve => {
    const done = () => {
      URL.revokeObjectURL(address);
      resolve(Number.isFinite(player.duration) ? Math.round(player.duration) : 0);
    };
    player.onloadedmetadata = done;
    player.onerror = done;
    setTimeout(done, LENGTH_MS);
    player.preload = "metadata";
    player.src = address;
  });
}

export const withFiles = Base => class extends Base {
  async drop(event) {
    event.preventDefault();
    const { files } = event.dataTransfer;
    const world = this.view.toWorld(event.clientX, event.clientY);
    const pictures = picturesIn(event.dataTransfer);
    const canvas = [...files].find(file => file.name.endsWith(".canvas"));
    if (!this.store.canEdit) {
      return;
    }
    if (pictures.length && files.length <= pictures.length) {
      this.addPictures(pictures, world);
    } else if (canvas) {
      this.loadCanvas(canvas);
    } else if (files.length) {
      this.addFiles([...files], world);
    } else {
      this.store.cursor = world;
      this.tools.pasteText(event.dataTransfer.getData("text/plain").trim() || "…");
    }
  }

  // sources: [{ file, url }]. place: where they were dropped; without it they find free room by themselves.
  async addPictures(sources, place = null) {
    if (!sources.length) {
      return;
    }
    const what = sources.length === 1 ? "картинку" : `картинки: ${sources.length}`;
    this.say(`Загружаю ${what}`, true);
    const { uploaded, failed } = await uploadAll(this.boardId, sources,
      share => this.say(`Загружаю ${what}, ${Math.round(share * 100)} %`, true));
    this.hint.hidden = true;
    this.tools.addPictures(uploaded, place);
    if (failed.length) {
      toast(`Не загружено: ${failed.length}. ${failed[0].message}`, { isBad: true, action: "Повторить",
        onAction: () => this.addPictures(failed.map(entry => entry.source), place) });
    }
  }

  // Sound, video, PDF and office files stand as cards; pictures among them go their usual way.
  // A block may ask what the file shall become (an Excel file: a table?). isAsIs: that was asked already.
  async addFiles(files, place = null, { isAsIs = false } = {}) {
    const pictures = files.filter(isPictureFile);
    this.addPictures(pictures.map(file => ({ file })), place);
    const others = files.filter(file => !pictures.includes(file) && (isAsIs || !isTaken("takeFile", this, file, place)));
    const { height } = createObject("media");
    let count = 0;
    for (const file of others) {
      try {
        const say = share => this.say(`Загружаю «${file.name}», ${Math.round(share * 100)} %`, true);
        say(0);
        const type = kindOfFile(file);
        if (type.startsWith("video/")) {
          const spot = place && this.view.objectAt(...place);
          if (isFilmPlace(spot) && !spot.locked) {
            await fillFilmPlace(this, spot, file);
            continue;
          }
          const film = await uploadFilm(this.boardId, file, type, say);
          const size = { width: film.width || createObject("media").width, height: film.height || height };
          this.tools.create("media", place ? [place[0], place[1] + count * (size.height + BOARD_RULES.gap)] : this.tools.freePoint("media", size), film,
            { isTyped: false });
          count += 1;
          continue;
        }
        if (mayRead(type)) {
          const card = await uploadDocument(this.boardId, file, type, say);
          const size = { width: card.width || createObject("media").width, height: card.height || height };
          this.tools.create("media", place ? [place[0], place[1] + count * (size.height + BOARD_RULES.gap)] : this.tools.freePoint("media", size), card,
            { isTyped: false });
          count += 1;
          continue;
        }
        const seconds = type.startsWith("audio") ? await lengthOf(file) : 0;
        const uploaded = await uploadBlob(this.boardId, new Blob([file], { type }), file.name, say);
        const point = place ? [place[0], place[1] + count * (height + BOARD_RULES.gap)] : this.tools.freePoint("media");
        this.tools.create("media", point, { ...uploaded, mime: type, ...(seconds ? { seconds } : {}) }, { isTyped: false });
        count += 1;
      } catch (error) {
        toast(`Не загружено: ${error.message}`, { isBad: true });
      }
    }
    this.hint.hidden = true;
  }

  async openFile(object) {
    if (object.track?.length || object.story) {
      this.talktrack.play(object);
      return;
    }
    if (isFilmPlace(object)) {
      this.store.canEdit && await fillFilmPlace(this, object);
      return;
    }
    if (isFilm(object)) {
      await openFilm(this, object).catch(error => toast(`Не открылось: ${error.message}`, { isBad: true }));
      return;
    }
    if (/^audio\//.test(object.mime || "")) {
      this.outside.openSound(object);
      return;
    }
    if (isReadable(object)) {
      await openReader(this, object);
      return;
    }
    if (object.mime !== "application/pdf") {
      this.downloadFile(object);
      return;
    }
    try {
      const address = URL.createObjectURL(await readPicture(object.file));
      openDialog(shortText(object), element("div", { class: "actions" },
        element("a", { class: "primary", "data-action": "open-pdf", href: address, target: "_blank" }, "Открыть в новой вкладке"),
        element("button", { type: "button", class: "ghost", "data-action": "download", onclick: () => this.downloadFile(object) },
          "Скачать")));
      // The tab that was opened keeps reading this address, so it lives as long as this page.
    } catch (error) {
      toast(`Не открылось: ${error.message}`, { isBad: true });
    }
  }

  async downloadFile(object) {
    try {
      if (isFilm(object)) {
        await saveFilm(this, object);
        return;
      }
      saveFile(object.name || "файл", await readPicture(object.file));
    } catch (error) {
      toast(`Не скачалось: ${error.message}`, { isBad: true });
    }
  }

  async cropPicture(object) {
    try {
      openCrop(object, URL.createObjectURL(await readPicture(object.file)), set => this.store.edit([{ id: object.id, set }]));
    } catch (error) {
      toast(`Не открылась: ${error.message}`, { isBad: true });
    }
  }

  // The name of the page, a line about it and its picture come a moment later; a page that says nothing stays an address.
  async describeLink(id) {
    const { url, type } = this.store.objects.get(id) || {};
    try {
      const own = await boardCard(url);
      if (own) {
        this.store.edit([{ id, set: { text: own.title, ...(own.file ? { file: own.file, height: LINK_HEIGHT } : {}) } }], { isUndoable: false });
        return;
      }
      const { title, about, hasPicture } = await call("link_preview", { url });
      const set = { ...(title ? { text: title } : {}), ...(about && type === "link" ? { notes: about } : {}) };
      if (Object.keys(set).length && !this.store.objects.get(id)?.text) {
        this.store.edit([{ id, set }], { isUndoable: false });
      }
      if (hasPicture) {
        const { uploaded: [picture] } = await uploadAll(this.boardId, [{ url }], () => {});
        const object = this.store.objects.get(id);
        if (picture && object) {
          this.store.edit([{ id, set: { file: picture.file, ...(type === "link" ? { height: Math.max(object.height, LINK_HEIGHT) }
            : {}) } }], { isUndoable: false });
        }
      }
    } catch (error) {
      // No name for this page: the card shows the address, nothing is lost.
      console.info("link preview", error.message);
    }
  }

  async replacePicture(object) {
    const [file] = await pickFiles("image/*");
    if (!file) {
      return;
    }
    const { uploaded: [picture], failed } = await uploadAll(this.boardId, [{ file }],
      share => this.say(`Загружаю картинку, ${Math.round(share * 100)} %`, true));
    this.hint.hidden = true;
    if (!picture) {
      toast(`Картинка не загружена: ${failed[0].message}`, { isBad: true });
      return;
    }
    // The place and the size stay; of a picture of other sides the middle is seen.
    this.store.edit([{ id: object.id, set: { file: picture.file, name: picture.name, crop: middleCrop(object, picture), url: null, credit: null } }]);
  }

  async openPicture(object) {
    try {
      const blob = await readPicture(object.file);
      const address = URL.createObjectURL(blob);
      const source = object.url && hostOf(object.url);
      const extension = blob.type.split("/")[1].replace("jpeg", "jpg");
      const name = object.name || "картинка";
      openDialog(shortText(object), [element("img", { class: "bigpicture", src: address, alt: name }),
        element("div", { class: "actions" },
          element("button", { type: "button", class: "primary", "data-action": "save-picture",
            onclick: () => saveFile(/[.]\w{3,4}$/.test(name) ? name : `${name}.${extension}`, blob) }, "Скачать"),
          source ? element("a", { class: "ghost", href: object.url, target: "_blank", rel: "noopener noreferrer" }, `Источник: ${source}`)
            : null)],
      { wide: true, onClose: () => URL.revokeObjectURL(address) });
    } catch (error) {
      toast(`Не открылась: ${error.message}`, { isBad: true });
    }
  }

  // The pictures of a tracker item (ideas are often references) next to its card.
  async unpackCard(object) {
    try {
      this.say(`Беру картинки ${object.code}`, true);
      const sources = await trackerPictures(object.code);
      this.hint.hidden = true;
      if (!sources.length) {
        toast(`У ${object.code} нет картинок`);
      }
      this.addPictures(sources, this.besideOf(object));
    } catch (error) {
      this.hint.hidden = true;
      toast(`Не получилось: ${error.message}`, { isBad: true });
    }
  }

  besideOf(object) {
    return [object.x + object.width + PICTURE_WIDTH / 2 + 40, object.y + object.height / 2];
  }

  // ---------------------------------------------------------------- files

  async importCanvas() {
    const [file] = await pickFiles(".canvas,.json,.boardzip,application/json");
    if (file && !isTaken("takeFile", this, file, null)) {
      this.loadCanvas(file);
    }
  }

  async loadCanvas(file) {
    try {
      const canvas = await readCanvasFile(file);
      const { objects } = await call("import_canvas", { canvas, board: this.boardId });
      this.store.hurry();
      toast(`Загружено объектов: ${objects}. Они в свободном месте доски`, { action: "Показать всё", onAction: () => this.view.fitAll() });
    } catch (error) {
      toast(`Файл не загружен: ${error.message}`, { isBad: true });
    }
  }

  trashBoard() {
    confirmDialog("Убрать доску в корзину?", `«${this.store.board.title}» уйдёт из списка у всех. Вернуть её можно из корзины досок.`,
      "Убрать", async () => {
      try {
        await call("board_trash", { board: this.boardId });
        location.hash = "#/";
      } catch (error) {
        toast(error.message, { isBad: true });
      }
    });
  }
};
