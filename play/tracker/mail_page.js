// «Почта» in the settings: from which addresses a person writes, the signature, what is kept out. While the studio has no mail of its own
// the page
// says so plainly. The server's part: Tools/Tracker/core/mail.mjs.
import { html } from "tracker/base";
import { api, isOwner } from "tracker/api";
import { ask } from "tracker/dialogs";
import { copyLink, press, save } from "tracker/service_kit";

export const loadMail = async () => ({ mail: await api("mail_box").catch(() => null) });

export function mailPart({ mail }) {
  if (!mail) {
    return "";
  }
  return html`<section class="panelbox"><h3>Почта</h3>${mail.is_on ?
    html`<p>Письмо на свой адрес становится твоей записью. ${press("mail-address", "Скопировать мой адрес")}</p>`
    : html`<p class="muted">У студии пока нет своей почты, поэтому письма не приходят и не уходят. Адреса и подпись можно подготовить заранее.</p>`}
    <div class="fld-row"><span class="fld-name">Пишу с адресов</span><span class="grow">${mail.senders.map(address =>
      html`<span class="svc-view">${address} ${press("mail-sender-off", "✕", { mail: address },
        "ghost small")}</span> `)}${mail.senders.length ? "" : "не названы"}</span>${press("mail-sender", "Добавить", {},
          "ghost small")}</div>
    <div class="fld-row"><span class="fld-name">Подпись</span><span class="grow">${mail.with_name ? "имя" : "без имени"}${mail.signature ?
      html`, ${mail.signature}` : ""}</span>${press("mail-look", "Изменить", {}, "ghost small")}</div>
    ${isOwner() ? html`<div class="fld-row"><span class="fld-name">Отсев писем</span><span class="grow">${mail.filters.map(filter =>
      html`<span class="svc-view">${filter.kind === "block" ? "не брать" : "брать"}: ${filter.word} ${press("mail-filter-off", "✕",
        { kind: filter.kind, word: filter.word }, "ghost small")}</span> `)}${mail.filters.length ? "" : "ничего"}</span>
      ${press("mail-filter", "Добавить", {}, "ghost small")}</div>` : ""}</section>`;
}

export const MAIL_ACTIONS = {
  async "mail-address"() {
    await copyLink((await api("mail_address", { kind: "person" })).address, "Адрес скопирован");
  },
  async "mail-sender"() {
    const values = await ask({ title: "Мой адрес", button: "Добавить",
      fields: [{ name: "mail", title: "Почта", type: "email", required: true }] });
    if (values) {
      await save("mail_sender", values);
    }
  },
  "mail-sender-off": ({ mail }) => save("mail_sender", { mail, remove: true }),
  async "mail-look"(_, { extra: { mail } }) {
    const values = await ask({ title: "Подпись под письмами",
      fields: [{ name: "with_name", title: "Ставить моё имя", type: "flag", value: mail.with_name },
        { name: "signature", title: "Подпись", type: "area", value: mail.signature }] });
    if (values) {
      const { preview } = await save("mail_look", values);
      await ask({ title: "Так будет выглядеть письмо", button: "Хорошо",
        fields: [{ name: "preview", title: "Письмо", type: "area", rows: 6, value: preview }] });
    }
  },
  async "mail-filter"() {
    const values = await ask({ title: "Отсев писем", button: "Добавить",
      fields: [{ name: "kind", title: "Что делать", options: [["block", "не брать такие письма"],
        ["allow", "чужие письма брать только от таких"]] }, { name: "word", title: "Адрес, домен или слово в теме", required: true }] });
    if (values) {
      await save("mail_filter", values);
    }
  },
  "mail-filter-off": ({ kind, word }) => save("mail_filter", { kind, word, remove: true }),
};
