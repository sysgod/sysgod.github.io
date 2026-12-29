// Boards and pages that live on a board in a frame of their own (spec BD-03 §22): a card of a link becomes a frame and back.
import { embedOf, frameOf } from "./shared/embeds.mjs";
import { createObject, isThing, topLayer } from "./shared/objects.mjs";
import { call } from "./api.mjs";
import { toast } from "./dom.mjs";

const KEPT = ["x", "y", "z", "frame", "group", "url", "locked"];
const HOLDS = ["fromId", "toId", "target", "tailTo", "under", "source"];

// The kind of a thing never changes, so another one takes its place together with its lines and comments.
function replaceBy(screen, object, type, more = {}) {
  const { store, tools } = screen;
  const kept = Object.fromEntries(KEPT.filter(field => object[field] !== undefined).map(field => [field, object[field]]));
  const made = { ...createObject(type, {}), ...kept, ...more, z: object.z ?? topLayer(store.objects.values()) + 1 };
  const { id, ...set } = made;
  const holders = [...store.objects.values()].filter(other => HOLDS.some(field => other[field] === object.id)).map(other => ({ id: other.id,
    set: Object.fromEntries(HOLDS.filter(field => other[field] === object.id).map(field => [field, id])) }));
  store.edit([{ id, set }, ...holders, { id: object.id, set: { deleted: true } }]);
  tools.select([id]);
  return id;
}

async function liveHere(screen, object) {
  const frame = frameOf(object.url);
  if (!frame) {
    toast("Эту страницу нельзя открыть на доске: нужен обычный адрес https без пароля", { isBad: true });
    return;
  }
  try {
    if (frame.isPage) {
      const { allowed } = await call("page_look", { url: object.url });
      if (!allowed) {
        toast("Этот сайт запретил показывать себя на других страницах. Остаётся ссылкой");
        return;
      }
    }
    // The name of a board is not kept on the card: somebody who sees this board may not be allowed to know that one.
    replaceBy(screen, object, "embed", { name: frame.name, ...(frame.isHome ? {} : { text: object.text || "" }) });
    toast(frame.isHome ? "Доска откроется прямо здесь, каждому с его правами" : "Страница откроется прямо здесь");
  } catch (error) {
    toast(error.message, { isBad: true });
  }
}

export function embedEntries(screen, chosen) {
  const [object] = chosen;
  if (chosen.length !== 1 || !isThing(object) || !["link", "embed"].includes(object.type) || !screen.store.canEdit || object.locked) {
    return [];
  }
  if (object.type === "embed") {
    return [{ name: "embed-open", icon: "play", label: "Открыть здесь", run: () => screen.openLink(object) },
      { name: "embed-whole", icon: "fit", label: "Открыть во весь экран", run: () => {
        screen.openLink(object);
        screen.outside.setWhole(true);
      } },
      { name: "embed-to-link", icon: "link", label: "Сделать закладкой", run: () => replaceBy(screen, object, "link",
        { text: object.text || "" }) }];
  }
  const frame = embedOf(object.url) || frameOf(object.url);
  return frame ? [{ name: "embed-here", icon: "play", label: frame.isHome ? "Открывать доску здесь" : "Показывать страницей",
    run: () => liveHere(screen, object) }] : [];
}
