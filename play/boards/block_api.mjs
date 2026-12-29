// Block "api" on the page (catalogue "integrations"): the ties of a board with other services. Server: Tools/Boards/core/block_api.mjs.
import { hasService, isGuest } from "./api.mjs";
import { openMeeting } from "./calendar_window.mjs";
import { openChat } from "./chat_wishes.mjs";
import { openHelp } from "./help_page.mjs";
import { openHooks } from "./hooks_window.mjs";
import { button } from "./page_parts.mjs";
import { openPicker } from "./picker_page.mjs";

const mayTell = ({ store }) => !isGuest() && hasService("tracker") && store.canDiscuss;

export const apiBlock = {
  name: "api",
  icons: { hook: "M12 4v9a4 4 0 1 1-4-4M12 4l-3 3M12 4l3 3", plane: "M3 11l18-8-6 18-4-7z" },
  routes: [{ pattern: /^#\/helper$/, open: openHelp }, { pattern: /^#\/pick(?:\?(.*))?$/, open: openPicker }],
  boardMenu: screen => [
    isGuest() ? null : { name: "meeting-file", icon: "calendar", label: "Встреча и сроки в календарь", run: () => openMeeting(screen) },
    mayTell(screen) ? { name: "to-chat", icon: "plane", label: "В чат студии", run: () => openChat(screen) } : null,
    screen.store.me.level === "manage" && !isGuest() ? { name: "hooks", icon: "hook", label: "Вебхуки",
      run: () => openHooks(screen.boardId) } : null,
  ],
  objectMenu: (screen, chosen) => [chosen.length === 1 && mayTell(screen) ? { name: "thing-to-chat", icon: "plane", label: "В чат студии",
    run: () => openChat(screen, chosen[0]) } : null],
  helpEntries: ({ close }) => (isGuest() ? [] : [button("Подключить помощника", "help-connect", () => {
    close();
    location.hash = "#/helper";
  })]),
};
