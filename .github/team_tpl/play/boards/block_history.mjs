// Block "history" on the page (spec BD-03 §20): who made an object. The panel itself lies in history_panel.mjs.
import { isGuest } from "./api.mjs";
import { guarded } from "./page_parts.mjs";
import { openInfo } from "./history_panel.mjs";

export const historyBlock = {
  name: "history",
  icons: { info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 11v5M12 7.6v.1" },
  objectMenu: (screen, chosen) => [chosen.length === 1 && !isGuest() ? { name: "object-info", icon: "info", label: "Кто создал и правил",
    run: guarded(() => openInfo(screen, chosen[0])) } : null],
};
