// Who waits for whom, on the card: both sides, the kind of the link, the spare days; a new link from either side.
import { changed } from "tracker/hooks";
import { html, icon } from "tracker/base";
import { canEdit } from "tracker/api";
import { statusPill } from "tracker/views";
import { ask } from "tracker/dialogs";
import { cardNow, openCard, openCode } from "tracker/card";
import { editLink, KIND_LABEL, lagOf, lagText, linkFields, linkMade } from "tracker/gantt_tools";

const kindText = link => [link.kind === "fs" ? "" : KIND_LABEL[link.kind], lagText(link.lag)].filter(Boolean).join(", ");

// `isWaiting`: the open card waits for `link`; otherwise the open card holds it.
function tie(link, item, isWaiting) {
  const [blocker, blocked] = isWaiting ? [link.code, item.code] : [item.code, link.code];
  const words = kindText(link);
  return html`<div class="linkline tie"><a href="#/item/${link.code}"><span class="code">${link.code}</span> ${link.title}</a>
    ${words ? html`<span class="mark">${words}</span>` : ""}${statusPill(link.status)}${canEdit() ? html`<button type="button"
      class="ghost small icon" data-card="tie" data-blocker="${blocker}"
      data-blocked="${blocked}" data-kind="${link.kind}" data-lag="${link.lag}" title="Вид связи, запас, убрать"
        aria-label="Изменить связь с ${link.code}">${icon("settings", 15)}</button>` : ""}</div>`;
}

export function tiesBlock({ item, waits_links: waits = [], holds_links: holds = [] }) {
  if (!waits.length && !holds.length && !canEdit()) {
    return "";
  }
  return html`<section class="ties">${waits.length ? html`<h3>Ждёт</h3>${waits.map(link => tie(link, item, true))}` : ""}
    ${holds.length ? html`<h3>Её ждут</h3>${holds.map(link => tie(link, item, false))}` : ""}
    ${canEdit() ? html`<div class="actions"><button type="button" class="ghost small" data-card="tie-add" data-side="waits">Ждёт
      запись…</button>
      <button type="button" class="ghost small" data-card="tie-add" data-side="holds">Держит запись…</button></div>` : ""}</section>`;
}

async function fresh(code) {
  changed();
  if (openCode() === code) {
    await openCard(code, { quiet: true });
  }
}

export const TIE_ACTIONS = {
  async tie({ blocker, blocked, kind, lag }) {
    const { code, project } = cardNow().item;
    await editLink(blocker, blocked, { kind, lag: Number(lag), project });
    await fresh(code);
  },
  async "tie-add"({ side }) {
    const { code, project } = cardNow().item;
    const isWaiting = side === "waits";
    const values = await ask({ title: isWaiting ? `${code} ждёт` : `${code} держит`, button: "Связать",
      fields: [{ name: "code", title: "Номер записи", required: true, hint: "Например T-12" }, ...linkFields()] });
    if (values) {
      const other = values.code.toUpperCase();
      await linkMade(isWaiting ? other : code, isWaiting ? code : other, values.kind, { lag: lagOf(values), project });
      await fresh(code);
    }
  },
};
