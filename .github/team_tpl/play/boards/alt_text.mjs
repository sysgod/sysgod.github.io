// The words for a picture, a file, a table or a frame: what a person hears instead of seeing it. The helper may propose them.
import { pictureIn, TYPE_LABEL } from "./shared/objects.mjs";
import { createHelper } from "./assistant.mjs";
import { addressOf, call, isGuest, readPicture, readToken } from "./api.mjs";
import { element, field, formDialog } from "./dom.mjs";
import { openRoom } from "./live.mjs";
import { sendable } from "./helper_work.mjs";

const LONGEST = 1000;
const UNCLEAR = /^неясно\.?$/i;

// Nothing is written by the helper itself: its words come into the field, the person reads and saves them.
function helperPart(screen, object, area) {
  const about = element("p", { class: "muted", role: "status" },
    pictureIn(object) ? "Мурка посмотрит на картинку и предложит слова. Проверьте их."
      : "Картинки здесь нет: Мурка судит по имени и по тому, что лежит рядом, поэтому проверьте её слова.");
  const stop = new AbortController();
  const helper = createHelper({ call, openRoom, api: addressOf("api"), token: readToken, person: screen.store.me.person });
  let isAsking = false;
  const ask = element("button", { type: "button", class: "ghost", "data-action": "alt-help", onclick: async () => {
    if (isAsking) {
      stop.abort();
      return;
    }
    isAsking = true;
    ask.textContent = "Не ждать";
    try {
      // A picture that does not open is still described by the words around it.
      const picture = pictureIn(object) && await readPicture(pictureIn(object)).then(sendable).catch(() => null);
      const pictures = picture ? [picture] : [];
      const { answer } = await helper.ask("alt_text", { board: screen.boardId, object: object.id }, { pictures, signal: stop.signal,
        onWait: seconds => {
          about.textContent = `Мурка думает, ${seconds} с`;
        } });
      const words = String(answer).trim();
      if (UNCLEAR.test(words)) {
        about.textContent = "Мурка не поняла, что это. Опишите сами.";
      } else {
        area.value = words.slice(0, LONGEST);
        about.textContent = "Предложение Мурки. Прочитайте и поправьте.";
      }
    } catch (error) {
      about.textContent = error.message;
    }
    ask.hidden = true;
  } }, "Предложить");
  return { nodes: [element("div", { class: "actions" }, ask), about], close: () => {
    stop.abort();
    helper.close();
  } };
}

export function openAltForm(screen, object, { onSaved = () => {} } = {}) {
  const area = element("textarea", { name: "alt", rows: 4, maxlength: LONGEST, autofocus: true,
    placeholder: "Например: график, продажи растут с марта по май" });
  area.value = object.alt || "";
  const canAsk = !isGuest() && screen.store.me.kind !== "guest" && ["member", "owner"].includes(screen.store.me.role)
    && TYPE_LABEL[object.type];
  const helper = canAsk ? helperPart(screen, object, area) : null;
  formDialog(`Описание: ${TYPE_LABEL[object.type] || object.type}`,
    [field("Что здесь, для тех, кто не видит", area), ...(helper?.nodes || [])],
    "Сохранить", ({ alt }) => {
      const words = alt.replace(/\s+/g, " ").trim();
      if (words !== (object.alt || "")) {
        screen.store.edit([{ id: object.id, set: { alt: words || null } }]);
      }
      onSaved();
    }, { onClose: () => helper?.close() });
}
