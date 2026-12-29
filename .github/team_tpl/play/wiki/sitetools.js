// Choices about an address of another site (spec WK-05, block B1): what it becomes after pasting, how it turns from one look into another,
// a new address in its place, the owner's list of sites that may open inside pages.
import { call } from "./api.js";
import { formDialog, line } from "./asks.js";
import { button, make, openMenu, toast } from "./dom.js";
import { inlineTokens } from "./markdown.js";
import { bodyOf } from "./mediaview.js";
import { isWebAddress } from "./render.js";
import { newRow } from "./rows.js";
import { hostName, isPdfAddress, prepareFrames, SITE_NAMES, sitePreview } from "./siteview.js";
import { problemText, state } from "./state.js";

const LOOKS = [["link", "Ссылка", "link"], ["mention", "Упоминание", "globe"], ["bookmark", "Карточка", "bookmark"],
  ["embed", "Окно", "frame"]];
const cleanTitle = words => String(words || "").replace(/[[\]\\`*_<>|\n]/g, " ").replace(/\s+/g, " ").trim();
const writeTarget = url => (/[\s()]/.test(url) ? `<${url}>` : url);

// options: { path, canEdit(), images() }
export function addSites(editor, options) {
  const widgetRow = (name, lines, attributes = {}) => {
    const row = newRow({ kind: "widget", name, fence: "```", info: name }, lines.filter(Boolean).join("\n"));
    return Object.assign(row, { attributes });
  };

  // An address in another look: { words } for a line, { row } for a block of its own.
  async function lookOf(look, url) {
    if (look === "link") {
      return { words: url };
    }
    if (look === "mention") {
      const { title } = await sitePreview(url);
      return { words: `[${cleanTitle(title) || hostName(url)}](${writeTarget(url)} "mention")` };
    }
    if (look === "embed") {
      if (isPdfAddress(url)) {
        const saved = await call("file_from_web", { path: options.path, url });
        options.images()[saved.path.toLowerCase()] = saved.id;
        return { row: widgetRow("file", [saved.markdown.replace(/^!/, "")], { large: true }) };
      }
      return { row: widgetRow("embed", [url]) };
    }
    const card = await call("site_card", { path: options.path, url }).catch(() => ({}));
    if (card.image) {
      options.images()[card.path.toLowerCase()] = card.id;
    }
    return { row: widgetRow("bookmark", [url, card.title ? `title: ${cleanTitle(card.title)}` : "", card.text
      ? `text: ${card.text.replace(/\n/g, " ")}` : "",
      card.image ? `![](${writeTarget(card.image)})` : ""]) };
  }

  // ---------------- right after an address was pasted ----------------
  let choice = null;
  const closeChoice = () => {
    choice?.remove();
    choice = null;
    document.removeEventListener("pointerdown", onOutside, true);
    document.removeEventListener("keydown", onKey, true);
  };
  const onOutside = event => !choice?.contains(event.target) && closeChoice();
  // Typing goes on in the text. Arrow down steps into the choice, Escape puts it away.
  function onKey(event) {
    if (event.key === "ArrowDown" && !choice.contains(document.activeElement)) {
      event.preventDefault();
      event.stopPropagation();
      choice.querySelector("button").focus();
    } else if (choice.contains(document.activeElement) && ["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      const all = [...choice.querySelectorAll("button")];
      all[(all.indexOf(document.activeElement) + (event.key === "ArrowDown" ? 1 : all.length - 1)) % all.length].focus();
    } else if (event.key === "Escape") {
      event.stopPropagation();
      closeChoice();
    } else if (!choice.contains(document.activeElement)) {
      closeChoice();
    }
  }

  function offerLink(row, start, end, url) {
    closeChoice();
    const box = getSelection().rangeCount ? getSelection().getRangeAt(0).getBoundingClientRect() : row.element.getBoundingClientRect();
    const place = box.height ? box : row.element.getBoundingClientRect();
    const use = look => async () => {
      closeChoice();
      if (look === "link") {
        editor.focusRow(row, end);
        return;
      }
      try {
        const next = await lookOf(look, url);
        const at = editor.runsOf(row).map(run => run.text ?? " ").join("").indexOf(url);
        if (at < 0 || !editor.allRows().includes(row)) {
          return;
        }
        if (next.words) {
          editor.replaceRange(row, at, at + url.length, next.words);
        } else {
          editor.replaceRange(row, at, at + url.length, "");
          putRow(row, next.row);
        }
      } catch (error) {
        toast(problemText(error));
      }
    };
    choice = make("div", { class: "menu paste-choice", role: "menu", "aria-label": "Как показать адрес" },
      LOOKS.map(([look, label, sign]) =>
      button(label, use(look), { icon: sign, role: "menuitem", data: { role: `paste-${look}` } })));
    document.body.append(choice);
    const size = choice.getBoundingClientRect();
    choice.style.left = `${Math.max(8, Math.min(place.left, innerWidth - size.width - 8))}px`;
    choice.style.top = `${place.bottom + size.height + 8 < innerHeight ? place.bottom + 6 : Math.max(8, place.top - size.height - 6)}px`;
    document.addEventListener("pointerdown", onOutside, true);
    document.addEventListener("keydown", onKey, true);
  }

  function putRow(row, next) {
    editor.remember();
    const rows = editor.allRows();
    if (editor.isText(row) && !row.value.trim()) {
      rows.splice(rows.indexOf(row), 1, next);
    } else {
      editor.insertAfter(row, next);
    }
    editor.arrange();
    editor.changed();
    editor.onSelect([next]);
  }

  // ---------------- a block of a site ----------------
  // { url, look } of a window, of a card, or of a line that is one address.
  function siteOf(row) {
    if (row.kind === "widget" && ["embed", "bookmark"].includes(row.name)) {
      const url = bodyOf(row).plain.find(isWebAddress);
      return url ? { url, look: row.name } : null;
    }
    const tokens = row.kind === "paragraph" ? inlineTokens(row.value.trim()) : [];
    const [token] = tokens;
    return tokens.length === 1 && token.kind === "link" && isWebAddress(token.target)
      ? { url: token.target, look: token.isMention ? "mention" : "link" } : null;
  }

  async function turnSite(row, look, url) {
    try {
      const next = await lookOf(look, url);
      const fresh = next.row || newRow({ kind: "paragraph" }, next.words);
      const caption = row.kind === "widget" ? bodyOf(row).pairs.caption : "";
      if (caption && fresh.kind === "widget") {
        fresh.value += `\ncaption: ${caption}`;
      }
      const rows = editor.allRows();
      if (rows.includes(row)) {
        editor.remember();
        rows.splice(rows.indexOf(row), 1, fresh);
        editor.arrange();
        editor.changed();
        editor.onSelect([fresh]);
      }
    } catch (error) {
      toast(problemText(error));
    }
  }

  function changeAddress(row) {
    const { url } = siteOf(row) || { url: "" };
    const field = make("input", { type: "url", "aria-label": "Адрес", value: url, required: true });
    formDialog("Другой адрес", [line("Адрес", field)], "Заменить", async () => {
      const next = field.value.trim();
      if (!isWebAddress(next)) {
        throw new Error("Адрес начинается с https://");
      }
      if (row.name === "bookmark") {
        const { row: fresh } = await lookOf("bookmark", next);
        editor.view.change(row, { value: fresh.value }, { isRedrawn: true });
      } else {
        editor.view.change(row, { value: row.value.replace(url, () => next) }, { isRedrawn: true });
      }
    });
  }

  function captionDialog(row) {
    const { lines, pairs } = bodyOf(row);
    const field = make("input", { "aria-label": "Подпись", value: pairs.caption || "" });
    formDialog("Подпись", [line("Подпись", field)], "Готово", () => {
      const words = field.value.trim();
      editor.view.change(
        row, { value: [...lines.filter(entry => entry.trim() && !/^caption:/.test(entry)), words ? `caption: ${words}` : ""].filter(
        Boolean).join("\n") },
        { isRedrawn: true });
    });
  }

  const siteMenu = (row, site, anchor) => openMenu(anchor, [
    { label: "Открыть сайт", icon: "globe", role: "site-go", run: () => open(site.url, "_blank", "noopener,noreferrer") },
    row.kind === "widget" ? { label: "Заменить адрес…", icon: "edit", role: "site-change", run: () => changeAddress(row) } : null,
    row.name === "embed" ? { label: "Подпись…", icon: "text", role: "site-caption", run: () => captionDialog(row) } : null,
    ...LOOKS.map(([look, label, sign]) => ({ label: `Показать: ${label.toLowerCase()}`, icon: sign, isActive: look === site.look,
    role: `site-${look}`,
      run: () => look !== site.look && turnSite(row, look, site.url) })),
    state.me.role === "owner" ? { label: "Какие сайты можно открывать…", icon: "settings", role: "site-list", run: sitesDialog } : null,
  ].filter(Boolean), { label: "Сайт" });

  editor.siteEntries = (row, anchor) => {
    const site = siteOf(row);
    return site ? [{ label: "Сайт…", icon: "globe", role: "site", run: () => siteMenu(row, site, anchor) }] : [];
  };
  return { offerLink, changeAddress, putSite: async (row, look, url) => putRow(row, (await lookOf(look, url)).row), close: closeChoice };
}

// The owner lets more sites open inside pages. A window that is refused here would stay white: the page closes itself for all others.
export async function sitesDialog() {
  const hosts = await prepareFrames();
  const field = make("textarea", { rows: "6", "aria-label": "Сайты", data: { role: "site-hosts" },
    placeholder: "example.com\n*.example.com" });
  field.value = hosts.join("\n");
  formDialog("Какие сайты можно открывать в страницах", [make("p", { class: "soft", text: `Всегда можно: ${SITE_NAMES}.` }),
    line("Ещё разрешены, по одному в строке", field,
    "*.example.com разрешает все его части. Сайт сам может запретить окно: тогда об этом будет сказано")], "Сохранить", async () => {
    await state.screen?.save?.();
    await call("sites_set", { hosts: field.value.split(/[\s,]+/).filter(Boolean) });
    location.reload();
  });
}
