// Block "apps" on the page (catalogue "app-*"): programs that work beside a board. Server: Tools/Boards/core/block_apps.mjs.
import { isGuest } from "./api.mjs";
import { AppHost } from "./app_host.mjs";
import { openBoardApps, openShelf } from "./apps_page.mjs";

const PIECES = "M4 5h6v4a2 2 0 1 1 4 0V5h6v6h-3a2 2 0 1 0 0 4h3v5H4z";

export const appsBlock = {
  name: "apps",
  icons: { pieces: PIECES },
  routes: [{ pattern: /^#\/apps$/, open: openShelf }],
  panels: { app: { title: "Приложение", build: side => side.screen.apps.build(side) } },
  start(screen) {
    screen.apps = new AppHost(screen);
    return [screen.apps];
  },
  boardMenu: screen => (isGuest() ? [] : [...screen.apps.list.slice(0, 5).map(app => ({ name: `app-${app.id}`, icon: "pieces",
    label: app.name,
    run: () => screen.apps.open(app.id) })), { name: "apps", icon: "pieces", label: "Приложения", run: () => openBoardApps(screen) }]),
  objectMenu: (screen, chosen) => screen.apps.list.flatMap(app => app.actions.filter(action => !action.types.length
    || chosen.every(object => action.types.includes(object.type))).map(action => ({ name: `act-${app.id}-${action.id}`, icon: "pieces",
    label: `${action.title} · ${app.name}`, run: () => screen.apps.act(app, action, chosen) }))),
  // A card with an address opens it; one without shows itself in its app.
  openLink(screen, object) {
    if (object.type !== "appcard") {
      return false;
    }
    if (screen.apps.find(object.app)) {
      screen.apps.open(object.app)?.tell("card", { id: object.id, ref: object.appRef || "", item: object });
    } else if (/^https:\/\//.test(object.url || "")) {
      window.open(object.url, "_blank", "noopener,noreferrer");
    }
    return true;
  },
};
