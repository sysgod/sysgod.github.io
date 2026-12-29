// Changing an order with a mouse, a pen or a finger: press the grip, carry, let go. Works on whatever carries `data-order`.
//   dragOrder(container, { grip: ".grip", item: "[data-order]", onDrop(name, beforeName, target) })
// beforeName "" = after the last one of the same group; the target is the element the thing was dropped on.
const START = 5;
const EDGE = 60;

export function dragOrder(container, { grip, item, into = "", onDrop, signal }) {
  let held = null;

  const targetAt = (x, y) => {
    const under = document.elementsFromPoint(x, y).map(node => node.closest?.(into ? `${item}, ${into}` : item)).find(node => node
      && container.contains(node) && node !== held.node);
    return under || null;
  };
  const clear = () => container.querySelectorAll(".drop-before, .drop-after, .drop-into")
    .forEach(node => node.classList.remove("drop-before", "drop-after", "drop-into"));

  function move(event) {
    if (!held) {
      return;
    }
    const [dx, dy] = [event.clientX - held.x, event.clientY - held.y];
    if (!held.ghost && Math.hypot(dx, dy) < START) {
      return;
    }
    event.preventDefault();
    if (!held.ghost) {
      const box = held.node.getBoundingClientRect();
      held.ghost = held.node.cloneNode(true);
      held.ghost.classList.add("dragghost");
      held.ghost.removeAttribute("data-order");
      Object.assign(held.ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
      document.body.append(held.ghost);
      held.node.classList.add("dragheld");
    }
    held.ghost.style.transform = `translate(${dx}px, ${dy}px)`;
    const room = container.getBoundingClientRect();
    container.scrollTop += event.clientY < room.top + EDGE ? -12 : event.clientY > room.bottom - EDGE ? 12 : 0;
    clear();
    const target = targetAt(event.clientX, event.clientY);
    held.target = target;
    if (!target) {
      return;
    }
    if (into && target.matches(into)) {
      target.classList.add("drop-into");
      held.place = "into";
      return;
    }
    const box = target.getBoundingClientRect();
    const isRow = box.width > room.width * 0.7;
    held.place = (isRow ? event.clientY > box.top + box.height / 2 : event.clientX > box.left + box.width / 2) ? "after" : "before";
    target.classList.add(`drop-${held.place}`);
  }

  function end(event) {
    if (!held) {
      return;
    }
    const { node, ghost, target, place } = held;
    held = null;
    ghost?.remove();
    node.classList.remove("dragheld");
    clear();
    if (!ghost || !target || event.type === "pointercancel") {
      return;
    }
    const names = [...container.querySelectorAll(item)].filter(other => other !== node);
    const next = place === "before" ? target : place === "after" ? names[names.indexOf(target) + 1] : null;
    onDrop(node.dataset.order, next?.dataset.order || "", target, place);
  }

  container.addEventListener("pointerdown", event => {
    const node = event.target.closest?.(grip) && event.button === 0 ? event.target.closest(item) : null;
    if (node) {
      event.preventDefault();
      held = { node, x: event.clientX, y: event.clientY };
    }
  }, { signal });
  addEventListener("pointermove", move, { signal, passive: false });
  addEventListener("pointerup", end, { signal });
  addEventListener("pointercancel", end, { signal });
}
