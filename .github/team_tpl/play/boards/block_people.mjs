// Block "people" on the page (catalogue "admin", "profile"): signing in right here, my sign-in in the profile, letters off by a link, the
// sign-in that closes by itself when nobody works.
import { isGuest, readToken } from "./api.mjs";
import { entryDoor, keepSignedIn, openNewsOff } from "./entry_door.mjs";
import { entrySettings } from "./my_entry.mjs";

export const peopleBlock = {
  name: "people",
  routes: [{ pattern: /^#\/news-off\/([\w-]{20,200})$/, open: openNewsOff }],
  signInWays: entryDoor,
  settings: entrySettings,
  startPage: () => keepSignedIn(() => !isGuest() && !!readToken()),
};
