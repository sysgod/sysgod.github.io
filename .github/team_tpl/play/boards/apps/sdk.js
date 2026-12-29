// The other end of app_bridge.mjs, for the page of an app. A classic script with no parts to load:
//   <script src="https://sysgod.github.io/play/boards/apps/sdk.js"></script>   then `await boards.ready`.
// Words for people: Tools/Boards/Docs/Api.md, "Приложения".
(() => {
  const DRAG_FROM = 6;
  const answers = new Map();
  const listeners = new Map();
  let port = null;
  let number = 0;
  let setReady;
  const ready = new Promise(resolve => {
    setReady = resolve;
  });

  const ask = async (method, given = {}) => {
    await ready;
    number += 1;
    const id = number;
    return new Promise((resolve, reject) => {
      answers.set(id, { resolve, reject });
      port.postMessage({ id, method, given });
    });
  };

  const hear = ({ data }) => {
    if (data.event) {
      (listeners.get(data.event) || []).forEach(run => run(data.detail));
      return;
    }
    const waiting = answers.get(data.id);
    answers.delete(data.id);
    data.error ? waiting?.reject(new Error(data.error)) : waiting?.resolve(data.value);
  };

  window.addEventListener("message", event => {
    if (event.source === window.parent && event.data?.kind === "studio-app-welcome" && event.ports[0]) {
      [port] = event.ports;
      port.onmessage = hear;
      setReady();
    }
  });
  const on = (event, run) => {
    listeners.set(event, [...(listeners.get(event) || []), run]);
    return () => listeners.set(event, listeners.get(event).filter(known => known !== run));
  };

  // A thing pulled out of the panel onto the board, by a mouse or a finger. makeItem() -> { type, text, … }
  const draggable = (node, makeItem) => {
    node.style.touchAction = "none";
    node.addEventListener("pointerdown", start => {
      if (start.button) {
        return;
      }
      node.setPointerCapture(start.pointerId);
      let isMoving = false;
      const move = event => {
        const point = { x: event.clientX, y: event.clientY };
        if (isMoving) {
          ask("drag.move", point);
        } else if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > DRAG_FROM) {
          isMoving = true;
          ask("drag.start", { item: makeItem(), ...point }).catch(error => console.warn(error.message));
        }
      };
      const end = event => {
        node.removeEventListener("pointermove", move);
        node.removeEventListener("pointerup", end);
        node.removeEventListener("pointercancel", end);
        if (isMoving) {
          ask("drag.end", { x: event.clientX, y: event.clientY, isCancelled: event.type === "pointercancel" })
            .then(answer => node.dispatchEvent(new CustomEvent("dropped", { detail: answer })), error => console.warn(error.message));
        }
      };
      node.addEventListener("pointermove", move);
      node.addEventListener("pointerup", end);
      node.addEventListener("pointercancel", end);
    });
  };

  window.boards = {
    ready, on, draggable,
    info: () => ask("info"),
    items: { list: given => ask("items.list", given), selected: () => ask("items.selected"),
      add: items => ask("items.add", { items: [items].flat() }),
      set: items => ask("items.set", { items: [items].flat() }), remove: items => ask("items.remove", { items: [items].flat() }) },
    cards: { put: cards => ask("cards.put", { cards: [cards].flat() }) },
    storage: { get: (name = "") => ask("storage.get", { name }), set: (name, value) => ask("storage.set", { name, value }),
      remove: name => ask("storage.set", { name, value: null }) },
    people: () => ask("people"),
    view: { get: () => ask("view.get"), show: (...items) => ask("view.show", { items: items.flat() }),
      area: area => ask("view.show", { area }),
      select: (...items) => ask("view.select", { items: items.flat() }) },
    notify: (text, { bad = false } = {}) => ask("notify", { text, bad }),
    session: { start: (text = "") => ask("session.start", { text }), end: () => ask("session.end"),
      send: data => ask("session.send", { data }) },
    close: () => ask("close"),
  };
  window.parent.postMessage({ kind: "studio-app-hello" }, "*");
})();
