// A page with everything inside it goes to another studio, or a copy of somebody's page comes to me (spec WK-06 «Места»). The other studio
// is another base with a login of its own, so the words travel through this page: read here, written there, with the rights of the person
// in both.
import { call, callIn, fileBytes, readPlace, readToken, useToken } from "./api.js";
import { formDialog, line } from "./asks.js";
import { button, make, openDialog, toast } from "./dom.js";
import { pageAddress } from "./render.js";
import { goPlace, readPlaces } from "./places_menu.js";
import { askTracker } from "./services.js";
import { actions, fileOf, folderOf, go, problemText, relativePath } from "./state.js";
import { toBase64 } from "./transfer.js";

const MAIN = "main";

// "To me": the copy lies in the private folder, with the pages inside.
export async function takeCopy(page) {
  try {
    const { folder } = await call("private_place", {});
    const copy = await call("duplicate", { path: page.path, to: `${folder}/${fileOf(page.path)}`, children: true });
    await actions.loadSide();
    go(pageAddress(copy.path));
    toast(copy.copied?.length > 1 ? `В личном: страниц ${copy.copied.length}` : "Копия в личном");
  } catch (error) {
    toast(problemText(error));
  }
}

async function loginOf(place) {
  if (!readToken(place)) {
    const { token } = await askTracker("space_enter", { space: place, device: "" }, "");
    useToken(token, place);
  }
}

// The links to files that lie beside the pages are written for the new places of both.
const withFiles = (text, from, to, moved) => moved.reduce((words, file) => {
  const [old, next] = [relativePath(from, file.path), relativePath(to, file.newPath)];
  return old === next ? words : words.replaceAll(`](${old})`, `](${next})`).replaceAll(`](<${old}>)`, `](<${next}>)`);
}, text);

export async function carryPages({ page, place, folder, onStep = () => {} }) {
  await loginOf(place);
  const plan = await call("export_plan", { path: page.path, children: true });
  const root = folderOf(page.path);
  const target = path => `${folder}/${path.slice(root ? root.length + 1 : 0)}`;
  const texts = [];
  for (let waiting = plan.pages.map(entry => entry.path); waiting.length;) {
    const answer = await call("export_pages", { paths: waiting.slice(0, 60) });
    texts.push(...answer.pages);
    waiting = [...answer.more, ...waiting.slice(60)];
    if (!answer.pages.length) {
      break;
    }
  }
  const made = [];
  for (const entry of texts) {
    onStep(`Страницы: ${made.length + 1} из ${texts.length}`);
    made.push({ ...entry, ...await callIn(place, "create", { path: target(entry.path), text: entry.text }), oldPath: entry.path });
  }
  const moved = [];
  for (const file of plan.files) {
    onStep(`Файлы: ${moved.length + 1} из ${plan.files.length}`);
    const owner = made.find(entry => entry.text.includes(fileOf(file.path))) || made[0];
    const saved = await callIn(place, "file_add",
      { path: owner.path, name: fileOf(file.path), type: file.type, data: await toBase64(await fileBytes(file.id)) });
    moved.push({ path: file.path, newPath: saved.path });
  }
  for (const entry of made) {
    const text = withFiles(entry.text, entry.oldPath, entry.path, moved);
    if (text !== entry.text) {
      await callIn(place, "write", { path: entry.path, base: entry.rev, text });
    }
  }
  return { pages: made, files: moved.length, left: plan.left };
}

export async function carryDialog(page) {
  await actions.saveNow?.();
  const places = (await readPlaces()).filter(place => place.id !== readPlace());
  if (!places.length) {
    toast("Другой студии у вас нет: её заводит владелец");
    return;
  }
  const where = make("select", { "aria-label": "Куда" },
    places.map(place => make("option", { value: place.id || MAIN, text: place.title })));
  const folder = make("input", { "aria-label": "Папка там", value: "StudioDocs", required: true });
  const isMove = make("input", { type: "checkbox", data: { role: "carry-move" } });
  const step = make("p", { class: "soft", role: "status" });
  formDialog("В другую студию",
    [line("Куда", where), line("Папка там", folder),
      make("label", { class: "scope" }, isMove, make("span", { text: "Здесь убрать в корзину" })),
    make("p", { class: "soft",
      text: `«${page.title}» уйдёт вместе со вложенными страницами и файлами. Комментарии и старые версии остаются здесь.` }), step],
      "Перенести", async () => {
    const place = where.value === MAIN ? "" : where.value;
    const done = await carryPages({ page, place, folder: folder.value.trim().replace(/^\/+|\/+$/g, ""), onStep: words => {
      step.textContent = words;
    } });
    // The page leaves here only when all of it stands there.
    if (isMove.checked && !done.left) {
      await call("trash", { path: page.path });
      await actions.loadSide();
      go("#/");
    }
    const opened = openDialog("Готово",
      make("div", { class: "dialog-body", data: { role: "carried" } },
        make("p", { text: `Страниц: ${done.pages.length}, файлов: ${done.files}.${
      done.left ? ` Не ушло: ${done.left}, их запретили выгружать, поэтому здесь ничего не убрано.` : ""}` }),
      make("div", { class: "actions" }, button("Перейти туда", () => {
      opened.close();
      goPlace(place);
    }, { class: "primary", data: { role: "carried-go" } }))));
  });
}
