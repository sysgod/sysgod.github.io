// Asking the assistant where the text is written: "/мурка" or a space on an empty line (spec WK-05, block B1). The answer is shown first
// and gets into the page only by a press.
import { askHelper } from "./askhelper.js";
import { button, make, toast } from "./dom.js";
import { problemText } from "./state.js";

// options: { path, canEdit(), read(text) -> an element that shows this Markdown }
export function addHelperLine(editor, options) {
  let box = null;
  const close = () => {
    box?.remove();
    box = null;
  };

  function open(row) {
    close();
    const wish = make("textarea", { rows: "2", "aria-label": "Что сделать Мурке",
      placeholder: "Что написать? Например: план проверки игры из пяти шагов",
      data: { role: "helper-wish" } });
    const wait = make("div", {});
    const result = make("div", { class: "helper-result", hidden: true, data: { role: "helper-result" } });
    const foot = make("div", { class: "actions" });
    let answer = "";
    const back = () => {
      close();
      if (editor.allRows().includes(row)) {
        editor.focusRow(row, 0);
      }
    };
    const put = () => {
      close();
      editor.remember();
      editor.addMarkdown(row, answer);
      if (editor.isText(row) && !row.value.trim() && editor.allRows().length > 1) {
        editor.allRows().splice(editor.allRows().indexOf(row), 1);
        editor.arrange();
      }
      editor.changed();
    };
    async function ask() {
      if (!wish.value.trim()) {
        wish.focus();
        return;
      }
      foot.replaceChildren();
      result.hidden = true;
      try {
        ({ answer } = await askHelper("page_write", { path: options.path, wish: wish.value.trim(), after: editor.lineOf(row),
          ...(answer ? { earlier_text: answer } : {}) }, wait));
        if (!box) {
          return;
        }
        result.replaceChildren(options.read(answer));
        result.hidden = false;
        foot.replaceChildren(button("Убрать", back, { class: "quiet", data: { role: "helper-drop" } }),
          button("Переделать", ask, { class: "quiet",
          data: { role: "helper-again" } }), button("Вставить", put, { class: "primary", data: { role: "helper-put" } }));
      } catch (error) {
        toast(problemText(error));
        drawAsk();
      }
    }
    const drawAsk = () => foot.replaceChildren(button("Отмена", back, { class: "quiet" }),
      button("Спросить", ask, { class: "primary", data: { role: "helper-ask" } }));
    drawAsk();
    box = make("div", { class: "helper-line", role: "dialog", "aria-label": "Мурка" }, wish, wait, result, foot);
    box.addEventListener("keydown", event => {
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        back();
      } else if (event.key === "Enter" && !event.shiftKey && event.target === wish) {
        event.preventDefault();
        ask();
      }
    });
    // Under the line itself: it moves with the text while somebody else types above.
    row.element.append(box);
    wish.focus();
  }

  editor.keyHandlers.unshift((event, row) => {
    const isPlain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !event.isComposing;
    if (event.key !== " " || !isPlain || !options.canEdit() || row?.kind !== "paragraph" || event.target !== row.words
      || row.words.textContent.trim() || row.value) {
      return false;
    }
    event.preventDefault();
    open(row);
    return true;
  });
  return { open, close };
}
