// «Поделиться» of a phone opens the installed wiki with ?clip_title&clip_text&clip_url (manifest.json, share_target): they become the
// screen «Сохранить в
// вики» (clippage.js) before anything is drawn, and leave the address of the page.
const NAMES = { clip_title: "title", clip_text: "text", clip_url: "url" };

export function takeShared() {
  const given = new URLSearchParams(location.search);
  const found = Object.keys(NAMES).filter(name => given.get(name));
  if (!found.length) {
    return;
  }
  const words = new URLSearchParams(found.map(name => [NAMES[name], given.get(name)]));
  Object.keys(NAMES).forEach(name => given.delete(name));
  history.replaceState(null, "", `${location.pathname}${given.size ? `?${given}` : ""}#/clip?${words}`);
}
