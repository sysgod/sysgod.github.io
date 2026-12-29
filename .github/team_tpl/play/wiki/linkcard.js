// What stands inside words and can be pressed or pointed at: the card of a link (what is behind it; open, copy, change, take off) and the
// window of a date. The place of such a piece in the text is found through the caret, the only thing that knows both.
import { call } from "./api.js";
import { formDialog, line } from "./asks.js";
import { openPagePick } from "./dialogs.js";
import { button, icon, make, toast } from "./dom.js";
import { formulaWindow } from "./diagramview.js";
import { offsetAt } from "./inline.js";
import { inlineTokens, parseBlocks, plainText } from "./markdown.js";
import { sitePreview } from "./siteview.js";
import { copyText, pageMark } from "./state.js";

const OPEN_MS = 350;
const CLOSE_MS = 250;
const FRESH_MS = 60000;
const WORDS_SHOWN = 220;
const previews = new Map();

const cleanLabel = words => words.replace(/[[\]|\n]/g, " ").replace(/\s+/g, " ").trim();
const pathOf = link => {
  const found = (link.getAttribute("href") || "").match(/^#\/page\/([^/]+)/);
  return found ? decodeURIComponent(found[1]) : "";
};

// The first words of a page, asked once a minute at most.
async function previewOf(path) {
  const kept = previews.get(path);
  if (kept && Date.now() - kept.time < FRESH_MS) {
    return kept.found;
  }
  const page = await call("read", { path });
  const words = parseBlocks(page.text.slice(0, 6000)).filter(block => ["paragraph", "list", "quote", "callout"].includes(block.kind))
    .map(block => plainText(inlineTokens(block.raw.replace(/^\s*(?:[-*+>]|\d+[.)]|\[[ x]\])\s+/gm, ""))).replace(
    /\s+/g, " ").trim()).filter(Boolean).join(" ");
  const found = { title: page.title || path, words: words.slice(0, WORDS_SHOWN) + (words.length > WORDS_SHOWN ? "…" : "") };
  previews.set(path, { time: Date.now(), found });
  return found;
}

// options: { canEdit(), findPages(words) }
export function addLinkCard(editor, options) {
  const { root } = editor;
  let card = null;
  let timer = 0;

  const close = () => {
    clearTimeout(timer);
    card?.remove();
    card = null;
  };
  const closeSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(close, CLOSE_MS);
  };

  // { row, start, end } in letters, or null when the block cannot be typed in.
  function placeOf(node) {
    const row = editor.rowOf(node);
    if (!row?.words?.contains(node) || !options.canEdit() || editor.isLocked(row) || !editor.isText(row)) {
      return null;
    }
    const at = [...node.parentNode.childNodes].indexOf(node);
    const start = offsetAt(row.words, node.parentNode, at);
    const end = offsetAt(row.words, node.parentNode, at + 1);
    return end > start ? { row, start, end } : null;
  }

  function changeLink(link, place) {
    let page = pathOf(link);
    let label = link.textContent.trim();
    const isPageMark = link.matches(".page-link");
    const words = make("input", { value: label, "aria-label": "Слова", data: { role: "link-words" } });
    const address = make("input", { value: isPageMark ? page : link.dataset.target || link.getAttribute("href")
      || "", "aria-label": "Куда ведёт", data: { role: "link-address" } });
    address.addEventListener("input", () => {
      page = "";
    });
    const pick = button("Выбрать страницу", async () => {
      const found = await openPagePick("На какую страницу вести?");
      if (found) {
        page = found.path;
        address.value = found.path;
        if (!words.value.trim() || words.value.trim() === label) {
          words.value = found.title;
          label = found.title;
        }
      }
    }, { class: "quiet small", icon: "page" });
    formDialog("Ссылка", [line("Слова", words), line("Куда ведёт", address, "Адрес сайта или страница вики"), pick], "Готово", () => {
      const target = address.value.trim();
      const title = cleanLabel(words.value) || target;
      if (!target) {
        throw new Error("Напишите адрес или выберите страницу");
      }
      const isPage = !/^[a-z][\w+.-]*:|^#/i.test(target) && /\.md$/i.test(target);
      const full = isPage || /^(?:[a-z][\w+.-]*:|#|\.{0,2}\/)/i.test(target) ? target : `https://${target}`;
      editor.replaceRange(place.row, place.start, place.end, isPage && (page || isPageMark) ? pageMark({ path: target, title })
        : `[${title.replace(/([\\*_`<>~])/g, "\\$1")}](${/[\s()]/.test(full) ? `<${full}>` : full})`);
    });
  }

  function draw(link) {
    clearTimeout(timer);
    card?.remove();
    const path = pathOf(link);
    const address = link.getAttribute("href") || "";
    link.removeAttribute("title");   // the words of the browser would lie over the card
    const place = placeOf(link);
    const head = make("div", { class: "link-card-head" }, icon(path ? "page" : "link"),
      make("b", { text: path ? link.textContent.trim() : address }));
    const words = make("p", { class: "soft", text: path ? "Смотрю…" : "" });
    const act = (label, sign, role, run) => button(label, () => {
      close();
      run();
    }, { class: "quiet small", icon: sign, data: { role } });
    card = make("div", { class: "link-card", role: "dialog", "aria-label": "Ссылка", onpointerenter: () => clearTimeout(timer),
      onpointerleave: closeSoon },
      head, words, make("div", { class: "actions" }, act("Открыть", "share", "link-open", () => link.click()),
        act("Скопировать", "copy", "link-copy", () => copyText(link.href, "Ссылка скопирована")),
        place ? act("Изменить", "edit", "link-change", () => changeLink(link, place)) : null,
        place ? act("Убрать ссылку", "close", "link-off", () => {
          editor.replaceRange(place.row, place.start, place.end, link.textContent.replace(/([\\*_`[\]<>~])/g, "\\$1"));
          toast("Слова остались, ссылки больше нет");
        }) : null));
    document.body.append(card);
    const box = link.getClientRects()[0] || link.getBoundingClientRect();
    const put = () => {
      const size = card.getBoundingClientRect();
      card.style.left = `${Math.max(8, Math.min(box.left, innerWidth - size.width - 8))}px`;
      card.style.top = `${box.bottom + size.height + 8 < innerHeight ? box.bottom + 4 : Math.max(8, box.top - size.height - 4)}px`;
    };
    put();
    if (path) {
      const mine = card;
      previewOf(path).then(found => {
        head.querySelector("b").textContent = found.title;
        words.textContent = found.words || "На странице ещё нет текста";
      }).catch(error => {
        words.textContent = error.status === 403 ? "Эта страница для вас закрыта" : error.isOffline
          ? "Нет связи" : "Такой страницы больше нет";
      }).finally(() => mine === card && put());
    } else if (/^https?:/.test(address)) {
      const mine = card;
      words.textContent = "Смотрю…";
      sitePreview(address).then(({ title, text }) => {
        head.querySelector("b").textContent = title || address;
        words.textContent = [text, title ? address : ""].filter(Boolean).join(" · ") || "Сайт ничего о себе не сказал";
      }).finally(() => mine === card && put());
    } else {
      words.remove();
    }
  }

  const onOver = event => {
    const link = event.pointerType === "touch" || event.buttons ? null : event.target.closest?.(".words a[href], .item-text a[href]");
    if (!link || !root.contains(link) || link.matches(".item-code")) {
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(() => link.isConnected && draw(link), OPEN_MS);
    link.addEventListener("pointerleave", closeSoon, { once: true });
  };
  root.addEventListener("pointerover", onOver);
  root.addEventListener("keydown", close);
  addEventListener("scroll", close, { passive: true });

  async function openDate(element) {
    const place = placeOf(element);
    if (!place) {
      return;
    }
    const { dateWindow } = await import("./datewindow.js");
    dateWindow(element.dataset.date, markdown => editor.replaceRange(place.row, place.start, place.end, markdown),
      () => editor.replaceRange(place.row, place.start, place.end, ""));
  }
  root.addEventListener("click", event => {
    const formula = event.target.closest(".words .math-word");
    const place = formula && !event.shiftKey ? placeOf(formula) : null;
    if (place) {
      event.preventDefault();
      formulaWindow(editor, place, formula.dataset.tex);
      return;
    }
    const date = event.target.closest(".date-word[data-date]");
    if (date && !event.shiftKey) {
      event.preventDefault();
      openDate(date);
    }
  });

  return { close() {
    close();
    removeEventListener("scroll", close);
  } };
}
