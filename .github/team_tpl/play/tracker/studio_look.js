// What the studio puts on every page: its name, sign and colour, the strip with an announcement, the first steps of a newcomer.
import { html, icon, raw } from "tracker/base";
import { api, projectTitle, state } from "tracker/api";
import { thenChanged } from "tracker/access_kit";

const inkFor = color => {
  const [red, green, blue] = [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16) / 255).map(part => (part <= 0.03928
    ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.36 ? "#111418" : "#ffffff";
};

export function wearLook(root) {
  const { name = "", sign = "", color = "" } = state.start.studio.look || {};
  const title = root.querySelector(".sidehead b");
  if (title && (name || sign)) {
    title.textContent = `${sign} ${name || "Трекер"}`.trim();
  }
  document.title = document.title.replace(/Трекер$/, name || "Трекер");
  const isColor = /^#[0-9a-f]{6}$/i.test(color);
  document.body.classList.toggle("owncolor", isColor);
  if (isColor) {
    document.body.style.setProperty("--studio", color);
    document.body.style.setProperty("--studio-ink", inkFor(color));
  }
}

const isSafeLink = link => /^(https:\/\/|#\/)/.test(link);

const stripOf = ({ id, text, link, link_title: title }) => html`<div class="announce" role="status"><span>${text}${link && isSafeLink(link)
  ? html` <a href="${link}" ${link.startsWith("#")
  ? "" : raw("target=\"_blank\" rel=\"noopener noreferrer\"")}>${title || "Открыть"}</a>`
  : ""}</span><button type="button" class="icon ghost" data-act="announce-close" data-id="${id}"
  aria-label="Закрыть объявление">${icon("close", 16)}</button></div>`;

const stepsOf = ({ steps, projects }) => html`<section class="firststeps"><h3>Первые шаги</h3><ol>${steps.map(step => html`<li>${step.link
  && isSafeLink(step.link) ? html`<a href="${step.link}">${step
  .title}</a>` : step.title}</li>`)}${projects.map(key => html`<li><a href="#/project/${encodeURIComponent(key)}/overview">Посмотри проект
    «${projectTitle(key)}»</a></li>`)}</ol><button type="button"
  class="ghost small" data-act="steps-close">Больше не показывать</button></section>`;

// Above the content of the page: the strips on every page, the first steps only on «Мои».
export function showStrips(root) {
  const { announcements, first_steps: steps, view_only: isViewOnly } = state.start.studio;
  const main = root.querySelector("main");
  const parts = [...announcements.map(stripOf), isViewOnly ? html`<div class="announce quiet">Тебе открыт только просмотр: менять записи
    нельзя.</div>` : "",
    steps && (location.hash === "#/my" || !location.hash) ? stepsOf(steps) : ""];
  main?.insertAdjacentHTML("afterbegin", parts.map(part => part.text || "").join(""));
}

export const LOOK_ACTIONS = {
  "announce-close": thenChanged(({ id }) => api("announce_close", { id: Number(id) })),
  "steps-close": thenChanged(() => api("steps_close")),
};
