// Block «links» of the page: meetings, calendars by a link, news for other programs, tables in and files out, apps, the page for programmers.
// The server's part: Tools/Tracker/core/block_links.mjs.
import { APP_ACTIONS, APP_CARD_ACTIONS, appsView, cardApps, fillApps, loadApps } from "tracker/card_apps";
import { CONNECTION_ACTIONS, connectionsBlock, loadConnections } from "tracker/connections";
import { DEV_ACTIONS, DEV_FORMS, devTitle, devView, jobTitle, jobView, loadDev, loadJob } from "tracker/dev_page";
import { DOOR_ACTIONS, DOOR_FORMS, doorsView, loadDoors } from "tracker/doors_page";
import { EXPORT_ACTIONS, exportsView, IMPORT_ACTIONS, importChange, importTitle, importView, loadExports, loadImport, walkOn } from "tracker/imports_page";
import { drawFocus, FOCUS_ACTIONS, FOCUS_CARD, FOCUS_FORMS, focusButton, focusTitle, focusView, isFocused, loadFocus } from "tracker/focus";
import { BOARD_CARD, cardBoards, fillBoards } from "tracker/board_shows";
import { cameraButton, chatLinkButton, offerShows, SHOW_CARD, takeShot } from "tracker/link_shows";
import { cardMeetings, loadMeeting, loadMeetings, MEETING_ACTIONS, MEETING_FORMS, meetingsView, meetingTitle, meetingView } from "tracker/meetings";
import { html } from "tracker/base";
import { canEdit } from "tracker/api";

const outside = () => html`<section class="panelbox"><h3>Наружу и внутрь</h3><div class="actions"><a class="ghost" href="#/import">Залить таблицу</a><a class="ghost" href="#/exports">Выгрузки</a><a class="ghost" href="#/doors">Входящие адреса</a>
  <a class="ghost" href="#/apps">Приложения</a><a class="ghost" href="#/api">Для программистов</a></div></section>`;

export default {
  pages: {
    meetings: { title: "Встречи", load: loadMeetings, view: extra => meetingsView(extra) },
    meeting: { title: "Встреча", name: meetingTitle, load: loadMeeting, view: extra => meetingView(extra) },
    api: { title: "Для программистов", name: devTitle, load: loadDev, view: extra => devView(extra) },
    job: { title: "Долгая работа", name: jobTitle, load: loadJob, view: extra => jobView(extra) },
    doors: { title: "Входящие адреса", load: loadDoors, view: extra => doorsView(extra) },
    apps: { title: "Приложения", load: loadApps, view: extra => appsView(extra) },
    import: { title: "Залить таблицу", name: importTitle, load: loadImport, view: extra => importView(extra), ready: (extra, root) => walkOn(extra, root) },
    focus: { title: "Час без помех", name: focusTitle, load: loadFocus, view: extra => focusView(extra) },
    exports: { title: "Выгрузки", load: loadExports, view: extra => exportsView(extra) },
  },
  menu: [{ group: "last", order: 5, hash: "#/meetings", icon: "clock", title: "Встречи", isOn: base => /^#\/meetings?\b/.test(base) }],
  noticeKinds: [["meeting", "Встречи"], ["import,export,job", "Заливки и выгрузки"]],
  settingsData: () => loadConnections(),
  settings: [{ order: 20, view: connections => connectionsBlock(connections) }, { order: 21, view: outside }],
  projectLinks: [{ order: 60, view: project => (canEdit() ? html`<a class="ghost" href="#/import?project=${encodeURIComponent(project.key)}">Залить таблицу</a>` : "") }],
  cardParts: [{ order: 36, view: cardApps }, { order: 37, view: cardMeetings }, { order: 38, view: cardBoards }],
  cardButtons: [{ order: 60, view: focusButton }, { order: 61, view: cameraButton }, { order: 62, view: chatLinkButton }],
  cardChange: takeShot,
  cardDrawn(layer) {
    fillApps(layer);
    offerShows(layer);
    fillBoards(layer);
  },
  drawn: drawFocus,
  isBusy: isFocused,
  change: importChange,
  // The button stands on «Таблица» (table.js).
  actions: { "csv-load": (_, { route }) => location.assign(`#/import?project=${encodeURIComponent(route.project)}`), ...CONNECTION_ACTIONS, ...MEETING_ACTIONS, ...DEV_ACTIONS, ...DOOR_ACTIONS, ...APP_ACTIONS, ...IMPORT_ACTIONS, ...EXPORT_ACTIONS, ...FOCUS_ACTIONS },
  cardActions: { ...APP_CARD_ACTIONS, ...FOCUS_CARD, ...SHOW_CARD, ...BOARD_CARD },
  forms: { ...MEETING_FORMS, ...DEV_FORMS, ...DOOR_FORMS, ...FOCUS_FORMS },
};
