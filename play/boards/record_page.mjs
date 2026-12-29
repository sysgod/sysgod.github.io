// The page of the browser button (Tools/Boards/Extension): records a tab, a window, the screen, the camera or the voice from any site and
// puts the story on a chosen board. Whoever is not signed in is told so: the button itself holds no key.
import { TRACK } from "./shared/track.mjs";
import { createObject, topLayer } from "./shared/objects.mjs";
import { freePlace } from "./shared/layout.mjs";
import { agreesTo, call, readToken, uploadBlob } from "./api.mjs";
import { element, field, toast } from "./dom.mjs";
import { choose } from "./page_parts.mjs";
import { startRecording } from "./story_recorder.mjs";
import { clock } from "./voice_note.mjs";

const KINDS = [["screen", "Вкладка, окно или весь экран"], ["camera", "Камера и голос"], ["voice", "Только голос"]];

export async function openRecordPage(page, given) {
  if (!readToken()) {
    page.showState("Нужно войти", "Рассказ сохраняется на доску студии. Войдите в трекере и нажмите кнопку записи ещё раз.",
      element("a", { class: "primary", href: "../tracker/", target: "_blank" }, "Войти через трекер"));
    return;
  }
  document.title = "Записать рассказ";
  let boards;
  try {
    ({ boards } = await call("boards", {}));
  } catch (error) {
    page.showProblem(error);
    return;
  }
  const mine = boards.filter(board => ["edit", "manage"].includes(board.level ?? "edit"));
  if (!mine.length) {
    page.showState("Досок для рассказа нет", "Создайте доску: рассказ ляжет на неё.", page.toList());
    return;
  }
  // Words from the address are only words: the name of the page the button was pressed on.
  const about = (new URLSearchParams(given).get("title") || "").slice(0, 120);
  const kind = choose(KINDS, "screen", () => {}, { name: "kind" });
  const board = choose(mine.map(({ id, title }) => [id, title]), mine[0].id, () => {}, { name: "board" });
  const title = element("input", { name: "title", maxlength: 200, value: about });
  const box = element("div", { class: "stack" });
  const node = element("main", { class: "recordpage" }, element("h1", {}, "Записать рассказ"), box);
  page.root.replaceChildren(node);

  const showForm = () => box.replaceChildren(field("Что записать", kind), field("На какую доску", board), field("Название", title),
    element("button", { type: "button", class: "primary", "data-action": "record-start", onclick: record }, "Записать"));

  async function record() {
    if (!await agreesTo("recording")) {
      return;
    }
    const recording = await startRecording(kind.value, { onEnd: () => finish() });
    if (!recording) {
      return;
    }
    const time = element("b", { role: "timer" }, "0:00");
    let isOver = false;
    const finish = async () => {
      if (isOver) {
        return;
      }
      isOver = true;
      clearInterval(timer);
      const seconds = Math.max(1, Math.round(recording.passed()));
      save(await recording.finish(), seconds);
    };
    const timer = setInterval(() => {
      time.textContent = `${clock(recording.passed())} из ${clock(TRACK.mostSeconds)}`;
      if (!node.isConnected) {
        isOver = true;
        clearInterval(timer);
        recording.cancel();
      } else if (recording.passed() >= TRACK.mostSeconds) {
        finish();
      }
    }, 250);
    const preview = kind.value === "voice" ? null : element("div", { class: "storyframe is-screen" }, element("video", { class: "storyvideo",
      autoplay: true, playsinline: true }));
    if (preview) {
      preview.firstChild.muted = true;
      preview.firstChild.srcObject = recording.stream;
    }
    box.replaceChildren(...[element("div", { class: "who" }, element("i", { class: "recorddot" }), time), preview, element("div", { class: "actions" },
      element("button", { type: "button", class: "primary", "data-action": "record-done", onclick: finish }, "Готово"),
      element("button", { type: "button", class: "ghost", "data-action": "record-cancel", onclick: () => {
        isOver = true;
        clearInterval(timer);
        recording.cancel();
        showForm();
      } }, "Не сохранять"))].filter(Boolean));
  }

  async function save(blob, seconds) {
    const state = element("p", { role: "status" }, "Сохраняю рассказ");
    box.replaceChildren(state);
    const name = title.value.trim() || `Рассказ ${new Date().toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}`;
    try {
      const uploaded = await uploadBlob(board.value, blob, name, share => {
        state.textContent = `Сохраняю рассказ, ${Math.round(share * 100)} %`;
      });
      const { objects } = await call("open", { board: board.value });
      const known = new Map(objects.map(object => [object.id, object]));
      const { x, y } = freePlace(known);
      const story = createObject("media", { ...uploaded, x, y, text: name, mime: blob.type, seconds, story: kind.value, z: topLayer(objects) + 1 });
      const { id, ...set } = story;
      await call("change", { board: board.value, changes: [{ id, set }] });
      box.replaceChildren(element("p", {}, `«${name}» лежит на доске.`), element("div", { class: "actions" },
        element("a", { class: "primary", href: `#/${board.value}/story/${id}`, "data-action": "record-open" }, "Открыть"),
        element("button", { type: "button", class: "ghost", onclick: showForm }, "Записать ещё")));
    } catch (error) {
      toast(error.message, { isBad: true });
      box.replaceChildren(element("p", {}, `Рассказ не сохранён: ${error.message}. Запись ещё здесь, не закрывайте окно.`),
        element("button", { type: "button", class: "primary", "data-action": "record-again", onclick: () => save(blob, seconds) }, "Повторить"));
    }
  }

  showForm();
}
