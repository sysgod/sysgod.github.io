// Block "activities" on the page (catalogue "engage-*", "estimation-session", "widget-*", "flip-card", "custom-widgets-*").
// Server: Tools/Boards/core/block_activities.mjs.
import { ACTIVITY_KINDS } from "./shared/activity_rules.mjs";
import { mayHold, TOKEN_KINDS } from "./shared/tokens.mjs";
import { spotAt } from "./shared/widgets.mjs";
import { openActivityForm } from "./activity_form.mjs";
import { Activities, mayLead } from "./activity_panel.mjs";
import { openJoin } from "./join_page.mjs";
import { cardEntries, cardHands, openCardForm, openWheelForm, PlayWatch, wheelHands } from "./play_hands.mjs";
import { openWidgetForm, ownHands, OwnWidgets } from "./own_widgets.mjs";
import { addTray, keepTokens, openTokens, tokenHands, tokensOf, tokenTool, trayHands } from "./token_hands.mjs";

const TRAY_ICONS = { dot: "tray_dot", person: "tray_person", points: "tray_points", size: "tray_size" };

const activityHands = {
  tap(tools, object, world) {
    spotAt(object, ...world, tools.store.objects)?.kind === "open" && tools.screen.activities.open(object.id);
    return true;
  },
  type(tools, object) {
    tools.screen.activities.open(object.id);
    return true;
  },
  key: (tools, event, object) => (event.code === "Enter" ? () => tools.screen.activities.open(object.id) : null),
  cursor: (tools, object, world) => (spotAt(object, ...world, tools.store.objects)?.kind === "open" ? "pointer" : "move"),
  size: (object, set) => ({ ...set, width: Math.max(320, Math.round(set.width)), height: Math.max(240, Math.round(set.height)) }),
  buttons: (bar, object) => [bar.button("act_panel", "Открыть занятие (Enter)", () => bar.screen.activities.open(object.id),
    { "data-action": "activity-open" })],
};

export const activitiesBlock = {
  name: "activities",
  icons: {
    act_panel: "M4 5h16v11H4zM12 16v4M8 20h8M8 9h8M8 12h5",
    act_choice: "M4 6h3v3H4zM10 7.500h10M4 15h3v3H4zM10 16.500h10M4.800 16.300l1 1l1.800-2.300",
    act_open: "M4 5h16v11H10l-4 4v-4H4zM8 9h8M8 12h5",
    act_cloud: "M7 18a4 4 0 0 1-.500-8a5.500 5.500 0 0 1 10.500-1a4.500 4.500 0 0 1 0 9zM9 14h6",
    act_scales: "M4 7h16M4 12h16M4 17h16M8 5v4M15 10v4M11 15v4",
    act_ranking: "M10 6h10M10 12h10M10 18h10M4 5l1.500-1v5M4 11h2.500L4 14h2.500M4 16h2.500v4H4M4.500 18h2",
    act_matrix: "M4 4h16v16H4zM12 4v16M4 12h16M8 8v.1M16 16v.1",
    act_quiz: "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.700.300-1 .800-1 1.700M12 16.500v.1",
    act_estimate: "M6 4h12v16H6zM9 8h6M9 12h1M12 12h1M15 12h.1M9 16h1M12 16h1M15 16h.1",
    act_align: "M3 12h18M6 9v6M18 9v6M12 7v.1M10 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
    tray_dot: "M7 12a3 3 0 1 0 0-.1M15 7a2.500 2.500 0 1 0 0-.1M15 16a2.500 2.500 0 1 0 0-.1",
    tray_person: "M9 8a3 3 0 1 0 6 0a3 3 0 1 0-6 0M5 20c0-7 14-7 14 0",
    tray_points: "M5 8h14a4 4 0 0 1 0 8H5a4 4 0 0 1 0-8zM10 10v4M13 10h2v2h-2v2h2",
    tray_size: "M8 4L3 7l2 4 2-1v10h10V10l2 1 2-4-5-3a4 4 0 0 1-8 0z",
    wheel: "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 3v18M3 12h18M5.600 5.600l12.800 12.800M18.400 5.600L5.600 18.400",
    flipcard: "M8 4h11v14H8zM5 7v14h11M11.500 9h4M11.500 12h4",
    ownwidget: "M4 5h16v14H4zM4 9h16M9 12l-2.500 2.500L9 17M15 12l2.500 2.500L15 17",
  },
  tools: { token: tokenTool },
  widgets: { activity: activityHands, tray: trayHands, token: tokenHands, wheel: wheelHands, flipcard: cardHands, ownwidget: ownHands },
  insert: screen => [["Занятия", Object.entries(ACTIVITY_KINDS).map(([kind, { label }]) => ({ name: `act_${kind}`, label, run: () =>
    openActivityForm(screen, kind, null, { things: kind === "estimate" ? screen.tools.selected.filter(mayHold) : [] }) }))],
  ["Фишки и игры", [...Object.entries(TOKEN_KINDS).map(([kind, { label }]) => ({ name: TRAY_ICONS[kind], label, run: () => addTray(screen,
    kind) })),
    { name: "wheel", label: "Колесо выбора", run: () => openWheelForm(screen) }, { name: "flipcard", label: "Карточка с двумя сторонами",
      run: () => openCardForm(screen) }, { name: "ownwidget", label: "Свой виджет", run: () => openWidgetForm(screen) }]]],
  objectMenu: (screen, chosen) => [mayLead(screen) && screen.store.canEdit && chosen.length && chosen.every(mayHold) ? { name: "estimate",
    icon: "act_estimate",
    label: "Оценить командой", run: () => openActivityForm(screen, "estimate", null, { things: chosen }) } : null,
  chosen.length === 1 && screen.store.canEdit && tokensOf(screen, chosen[0]).length ? { name: "tokens", icon: "tray_dot",
    label: "Фишки на объекте",
    run: () => openTokens(screen, chosen[0]) } : null, ...cardEntries(screen, chosen)],
  panels: { activity: { title: "Занятие", build: side => side.screen.activities.build() } },
  routes: [{ pattern: /^#\/join(?:\/(\d{0,6}))?$/, open: ([, code = ""], page) => openJoin(page, code) }],
  start(screen) {
    keepTokens(screen);
    screen.activities = new Activities(screen);
    screen.ownWidgets = new OwnWidgets(screen);
    return [screen.activities, screen.ownWidgets, new PlayWatch(screen)];
  },
};
