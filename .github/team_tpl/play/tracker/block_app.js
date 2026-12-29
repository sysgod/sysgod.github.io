// Block «app» of the page: the tracker as an application: installed, without a network, a newer version, words shared from another program.
import { redraw } from "tracker/hooks";
import { ago, html, icon, plural, toast } from "tracker/base";
import { attempt, isGuest, state } from "tracker/api";
import { ask, openNewItem } from "tracker/dialogs";
import { install, installHint, isInstalled, startApp } from "tracker/install";
import { againWaiting, countWaiting, desk, dropKept, loadDevice, removeWaiting, sendWaiting } from "tracker/offline_desk";

const app = { canInstall: false, reload: null };

startApp({
  onInstallable(isPossible) {
    app.canInstall = isPossible;
    if (state.start && location.hash.startsWith("#/device")) {
      redraw();
    }
  },
  onUpdate(reload) {
    app.reload = reload;
    if (state.start) {
      redraw();
    }
  },
});

const clockOf = time => new Date(time).toLocaleString("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const topChips = () => html`${app.reload ? html`<button type="button" class="primary small" data-act="app-reload">Обновить</button>` : ""}
  ${desk.waiting.length ? html`<a class="chipbutton ${desk.waiting.some(row => row.problem) ? "hot" : ""}" href="#/device"
    title="Записано без сети">Ждут отправки: ${desk.waiting.length}</a>` : ""}
  ${state.offline && desk.shownFrom ? html`<span class="muted app-from">показано за ${clockOf(desk.shownFrom)}</span>` : ""}`;

const waitingLine = row => html`<div class="linkline"><span class="grow"><b>${row.words}</b>${row.files?.length
  ? html` <span class="muted">и файлов: ${row.files.length}</span>` : ""}<br>
  <span class="${row.problem ? "bad" : "muted"}">${row.problem || `записано ${ago(row.created)}, уйдёт само`}</span></span>
  ${row.problem ? html`<button type="button" class="ghost" data-act="app-again" data-id="${row.id}">Отправить ещё раз</button>` : ""}
  <button type="button" class="ghost danger" data-act="app-forget" data-id="${row.id}">Убрать</button></div>`;

function installPart() {
  if (isInstalled()) {
    return html`<p class="muted">Трекер открыт как приложение.</p>`;
  }
  if (app.canInstall) {
    return html`<p class="muted">Своё окно и значок, ссылки трекера открываются в нём.</p>
      <button type="button" class="primary" data-act="app-install">${icon("plus", 16)} Установить</button>`;
  }
  return html`<p class="muted">${installHint() || "В меню браузера выберите «Установить» или «Добавить на главный экран»."}</p>`;
}

const deviceView = ({ kept, bytes, newest }) => html`<div class="overview">
  ${desk.waiting.length ? html`<section class="panelbox"><h3>Написано без интернета</h3><p class="muted">Уйдёт на сервер само, когда появится
    связь.</p>${desk.waiting.map(waitingLine)}</section>` : ""}
  <section class="panelbox"><h3>Приложение</h3>${installPart()}</section>
  <section class="panelbox"><h3>Если пропадёт интернет</h3><p class="muted">${kept ? `Сохранено: ${plural(kept, "экран",
    "экрана", "экранов")}, место ${Math.max(1, Math.round(bytes / 1024))} КБ. Последний ${ago(newest)}.` : "Пока ничего не сохранено."}</p>${kept
    ? html`<button type="button" class="ghost danger" data-act="app-clean">Стереть с устройства</button>` : ""}</section></div>`;

// Words from another program («Поделиться») and the icon's own menu open the window of a new record, already filled in.
function openShared() {
  const given = new URLSearchParams(location.search);
  const [title, text, link] = ["share_title", "share_text", "share_link"].map(name => given.get(name)?.trim() || "");
  if (isGuest() || !(title || text || link || given.get("make"))) {
    return;
  }
  history.replaceState(null, "", `./${location.hash}`);
  openNewItem({ ...(title || text ? { title: (title || text).slice(0, 300) } : {}), body: [title ? text : "", link].filter(Boolean).join("\n") });
}

export default {
  pages: { device: { title: "Это устройство", forGuests: true, load: loadDevice, view: deviceView } },
  topbar: [{ order: 1, view: topChips }],
  settings: [{ order: 15, view: () => html`<section class="panelbox"><h3>Приложение</h3>
    <a class="ghost" href="#/device">Это устройство</a></section>` }],
  actions: {
    "app-reload": () => app.reload(),
    "app-install": async () => {
      app.canInstall = !await install();
      redraw();
    },
    "app-again": ({ id }) => againWaiting(Number(id)),
    async "app-forget"({ id }) {
      const row = desk.waiting.find(entry => entry.id === Number(id));
      if (await ask({ title: "Убрать неотправленное?", text: `${row.words}. Больше его нигде нет.`, button: "Убрать", fields: [] })) {
        await removeWaiting(row.id);
        redraw();
      }
    },
    async "app-clean"(_, shown) {
      await dropKept();
      shown.extra = await loadDevice();
      toast("Стёрто с этого устройства");
      redraw();
    },
  },
  begin() {
    attempt(countWaiting).then(sendWaiting);
    openShared();
  },
  drawn: () => (state.start?.inbox ? navigator.setAppBadge?.(state.start.inbox) : navigator.clearAppBadge?.())?.catch(() => {}),
};

addEventListener("tracker:online", () => {
  desk.shownFrom = 0;
  attempt(sendWaiting);
});
addEventListener("tracker:offline", () => state.start && redraw());
