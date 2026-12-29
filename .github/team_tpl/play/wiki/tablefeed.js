// The feed of a table: new rows on top with the text of their pages, reactions, comments and how many people have read them (spec WK-03
// «Лента»).
import { button, icon, iconButton, make, openMenu, timeText, toast } from "./dom.js";
import { parseBlocks, resolveTarget } from "./markdown.js";
import { pictureOf } from "./render.js";
import { problemText } from "./state.js";
import { drawCard, pageOfRow } from "./tablecards.js";
import { showValue } from "./tablecells.js";
import { titleTarget } from "./table.js";

const LETTERS = 700;
const MOST_PICTURES = 3;
const MOST_ENTRIES = 30;
const MOST_COMMENTS = 3;
const QUICK = ["👍", "🎉", "❤️", "👀", "🔥", "😂"];
const PICTURE = /!\[([^\]]*)\]\(<?([^)>\s]+)>?\)/g;

const pathOf = (grid, row) => {
  const target = titleTarget(row.cells[0]);
  return target ? resolveTarget(target, grid.options.path)?.path || "" : "";
};

// What the page of a row says: its words, cut to one screen, and its first pictures.
async function drawText(grid, row, place) {
  const found = await pageOfRow(grid, row);
  if (!found) {
    return;
  }
  const { page, words } = found;
  const plain = parseBlocks(page.text).filter(block => !["frontmatter", "code", "database", "linked"].includes(block.kind)).length;
  const isLong = words.length > LETTERS;
  const text = make("p", { class: "feed-text", text: isLong ? `${words.slice(0, LETTERS)}…` : words });
  const context = { ...grid.options.context, path: page.path, images: page.images };
  const pictures = [...page.text.matchAll(PICTURE)].slice(0, MOST_PICTURES).map(([, alt, target]) => pictureOf(target, alt, context));
  place.replaceChildren(...[plain && words ? text : null, isLong ? button("Читать дальше", () => {
    text.textContent = words;
    place.querySelector("button")?.remove();
  }, { class: "quiet small" }) : null, pictures.length ? make("div", { class: "feed-pictures" }, pictures) : null].filter(Boolean));
}

function drawReactions(grid, path, entry, redraw) {
  const react = async emoji => {
    try {
      await grid.options.call("page_react", { path, emoji });
      await redraw();
    } catch (error) {
      toast(problemText(error));
    }
  };
  return [...entry.reactions.map(mark => button(`${mark.emoji} ${mark.names.length}`, () => react(mark.emoji),
    { class: `quiet small reaction ${mark.mine ? "is-mine" : ""}`, title: mark.names.join(", "), "aria-pressed": String(mark.mine) })),
  iconButton("smile", "Поставить реакцию", event => openMenu(event.currentTarget, QUICK.map(emoji => ({ label: emoji,
    run: () => react(emoji) })),
    { label: "Реакция", className: "emoji-line" }), { class: "small" })];
}

async function drawComments(grid, path, place, redraw) {
  const { comments } = await grid.options.call("comments", { path });
  const field = make("input", { "aria-label": "Комментарий", placeholder: "Написать комментарий", maxlength: "2000" });
  const send = async event => {
    event.preventDefault();
    if (!field.value.trim()) {
      return;
    }
    try {
      await grid.options.call("comment", { path, text: field.value.trim() });
      await redraw();
      await drawComments(grid, path, place, redraw);
    } catch (error) {
      toast(problemText(error));
    }
  };
  const last = comments.filter(comment => !comment.resolved).slice(-MOST_COMMENTS);
  place.replaceChildren(...last.map(comment => make("p", { class: "feed-comment" }, make("b", { text: `${comment.author} ` }),
    comment.text)),
    make("form", { class: "date-pair", onsubmit: send }, field, make("button", { type: "submit", class: "quiet small",
      text: "Отправить" })));
}

// marks: the answer of "feed_marks" for all entries at once; redraw asks again after a reaction or a comment.
function drawUnder(grid, path, entry, redraw) {
  const place = make("div", { class: "feed-comments" });
  const toggle = button(entry.comments ? `Комментарии: ${entry.comments}` : "Комментировать", async () => {
    if (place.childElementCount) {
      place.replaceChildren();
      return;
    }
    await drawComments(grid, path, place, redraw).catch(error => toast(problemText(error)));
    place.querySelector("input")?.focus();
  }, { class: "quiet small", icon: "comment" });
  const bar = make("div", { class: "feed-bar" }, drawReactions(grid, path, entry, redraw), toggle,
    make("small", { class: "soft feed-readers", title: "Сколько людей открывали страницу" }, icon("eye"), String(entry.people)));
  return { bar, place };
}

export function drawFeed(grid) {
  const { table, rows, options } = grid;
  const stamp = table.columns.find(column => column.type === "created") || table.columns.find(column => column.type === "date");
  const creator = table.columns.find(column => column.type === "creator");
  const ordered = (grid.view.sorts.length ? rows : [...rows].reverse()).slice(0, (Number(grid.view.load) || MOST_ENTRIES) + grid.extra);
  const places = new Map();
  const cards = ordered.map(row => {
    const path = pathOf(grid, row);
    const card = drawCard(grid, row, [stamp?.name, creator?.name].filter(Boolean));
    const head = make("small", { class: "soft feed-head" }, creator ? make("b", { class: "feed-author" }, showValue(grid, row, creator))
      : null,
      stamp ? make("span", {}, showValue(grid, row, stamp)) : null);
    card.prepend(head);
    if (path && options.call) {
      const text = make("div", { class: "feed-page" });
      const under = make("div", { class: "feed-under" });
      card.append(text, under);
      places.set(path.toLowerCase(), { path, under, head });
      drawText(grid, row, text).catch(() => text.remove());
    }
    return card;
  });
  const fill = async () => {
    const { entries } = await options.call("feed_marks", { paths: [...places.values()].map(place => place.path) });
    for (const entry of entries) {
      const { path, under, head } = places.get(entry.path.toLowerCase()) || {};
      if (!under) {
        continue;
      }
      if (!head.childElementCount) {
        head.append(make("b", { class: "feed-author", text: entry.author }), make("span", { text: timeText(entry.created) }));
      }
      const { bar, place } = drawUnder(grid, path, entry, fill);
      const kept = under.querySelector(".feed-comments");
      under.replaceChildren(bar, kept?.childElementCount ? kept : place);
    }
  };
  if (places.size) {
    fill().catch(() => {});
  }
  return make("div", { class: "feed" }, cards);
}
