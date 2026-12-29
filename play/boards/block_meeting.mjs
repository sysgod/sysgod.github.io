// Block "meeting" on the page (catalogue, area «Встреча»). Server: Tools/Boards/core/block_meeting.mjs.
import { isGuest } from "./api.mjs";
import { ActionHands } from "./action_hands.mjs";
import { CallBox } from "./call_box.mjs";
import { recordsPanel } from "./call_record.mjs";
import { learnAudiences } from "./callable_people.mjs";
import { element, field, openDialog } from "./dom.mjs";
import { openFrameStyles } from "./frame_styles.mjs";
import { CursorWords, Laser } from "./meeting_cursor.mjs";
import { Groups } from "./meeting_groups.mjs";
import { Meeting } from "./meeting_hub.mjs";
import { Calls, Hands, PersonCards } from "./meeting_people.mjs";
import { CommonShow } from "./meeting_show.mjs";
import { ACTS } from "./shared/kinds_meeting.mjs";

const TOOLS = { timer: "Таймер", voting: "Голосование", hidden: "Личный режим", bring: "Позвать сюда", groups: "Группы",
  show: "Показ для всех", call: "Начать звонок" };
const mayManage = screen => screen.store.me.level === "manage" && !isGuest();
const areFrames = (screen, chosen) => screen.store.canEdit && chosen.length > 0
  && chosen.every(object => object.type === "frame" && !object.isStub && !object.locked);
const isButton = chosen => chosen.length === 1 && chosen[0].type === "action";

// Who may start what on this board. The service holds it (core/meeting_state.mjs).
function openRights(screen) {
  const { meeting } = screen;
  openDialog("Кто ведёт встречу", element("div", { class: "stack" }, element("p", { class: "muted" },
    "Кто на этой доске может запускать каждую часть встречи. Смотреть и участвовать могут все, кому доска открыта."),
  Object.entries(TOOLS).map(([tool, label]) => {
    const select = element("select", { "data-right": tool, onchange: async () => {
      const answer = await meeting.ask("meeting_rights", { [tool]: select.value });
      select.value = (answer?.rights || meeting.state.rights)?.[tool] || "edit";
    } }, element("option", { value: "edit" }, "все, кто меняет доску"), element("option", { value: "manage" }, "только владельцы доски"));
    select.value = meeting.state.rights?.[tool] || "edit";
    return field(label, select);
  })));
}

export const meetingBlock = {
  name: "meeting",
  icons: {
    raised: "M8 12V6.500a1.300 1.300 0 0 1 2.600 0V11V4.500a1.300 1.300 0 0 1 2.600 0V11"
      + "V6a1.300 1.300 0 0 1 2.600 0v8.500a5.500 5.500 0 0 1-10.300 2.700L4 13.500a1.400 1.400 0 0 1 2.300-1.500z",
    sayhere: "M4 4l5 12 2-5 5-2zM13 14h8v6h-4l-2 2v-2h-2z",
    laser: "M4 20l9-9M12 8l4 4M15 5l4 4M19 3v2M21 5h-2M20 11h1.500M13 2v1.500",
    call: "M5 4h4l2 5-2.500 1.500a11 11 0 0 0 5 5L15 13l5 2v4a1.500 1.500 0 0 1-1.500 1.500A15 15 0 0 1 3.500 5.500 1.500 1.500 0 0 1 5 4z",
    rooms: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
    silent: "M4 9.500h4L13 5v14l-5-4.500H4zM17 9l5 6M22 9l-5 6",
    grid4: "M4 5h6v5H4zM14 5h6v5h-6zM4 14h6v5H4zM14 14h6v5h-6z",
    action: "M4 8h16v9H4zM9 12.500h6M12 3v2M7 4l1 1.500M17 4l-1 1.500",
    frame_look: "M12 4a8 8 0 1 0 0 16c2 0 1.500-2 1-3s0-2 1.500-2H17a3 3 0 0 0 3-3c0-4.500-3.500-8-8-8M8 10h.01M12 8h.01M16 10h.01" },
  tools: { laser: { label: "Указка (Z)", key: "KeyZ", place: "none", isForReaders: true, words: "Ведите: след видят все и он сам тает",
    begin: (tools, start) => tools.screen.laser.begin(start), build: screen => screen.laser.options(screen) } },
  keys: [
    { code: "KeyW", keys: "W", meaning: "слова у курсора, Esc убирает", isOn: screen => screen.store.me?.level !== "view",
      run: screen => screen.words.open() },
    { code: "Enter", isOn: screen => isButton(screen.tools.selected), run: screen => screen.actions.run(screen.tools.selected[0]) },
  ],
  insert: screen => [["Вставить", [{ name: "action", icon: "action", label: "Кнопка", run: () => screen.actions.openNew() }]]],
  pressThing: (screen, object) => object.type === "action" && !!screen.actions.run(object),
  properties: (bar, chosen) => [
    isButton(chosen) && bar.screen.store.canEdit && !chosen[0].locked
      ? bar.button("edit", "Настроить кнопку", () => bar.screen.actions.change(chosen[0]), { "data-action": "button-setup" }) : null,
    areFrames(bar.screen, chosen) ? bar.button("frame_look", "Оформление рамок", event => openFrameStyles(bar.screen, event.currentTarget,
      chosen.map(frame => frame.id))) : null,
  ],
  objectMenu: (screen, chosen) => [
    isButton(chosen) ? { name: "act", icon: "play", label: ACTS[chosen[0].act]?.label || "Нажать",
      run: () => screen.actions.run(chosen[0]) } : null,
    areFrames(screen, chosen) && screen.meeting.may("groups") ? { name: "to_groups", icon: "rooms", label: "Группы встречи",
      run: () => screen.side.open("groups") } : null,
  ],
  boardMenu: screen => [
    screen.store.canEdit && [...screen.store.objects.values()].some(object => object.type === "frame")
      ? { name: "frame_styles", icon: "frame_look",
      label: "Оформить все рамки", run: () => openFrameStyles(screen, screen.top.querySelector("[data-action=menu]")) } : null,
    mayManage(screen) ? { name: "meeting_rights", icon: "people", label: "Кто ведёт встречу", run: () => openRights(screen) } : null,
  ],
  panels: { groups: { title: "Группы", build: side => side.screen.groups.build(side), follows: true },
    records: { title: "Записи звонков", build: recordsPanel } },
  showParts: screen => screen.common.parts(),
  start(screen) {
    const meeting = new Meeting(screen);
    const call = new CallBox(meeting);
    const common = new CommonShow(meeting);
    const hands = new Hands(meeting);
    const words = new CursorWords(meeting);
    Object.assign(screen, { meeting, callBox: call, common, hands, words });
    meeting.use(hands, words, new Laser(meeting), new Calls(meeting), new PersonCards(meeting), new Groups(meeting), common, call,
      new ActionHands(meeting), { changed: ({ private: closed }) => {
        screen.view.hidesNames = !!closed?.isNameless;
        screen.view.invalidate();
      } });
    learnAudiences(screen);
    window.boardScreen = screen;   // for the gates, as window.boardView
    return [meeting];
  },
};
