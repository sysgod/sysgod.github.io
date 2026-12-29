// In the text of a record a link to Figma, YouTube, Loom or Vimeo opens right under its line. Nothing is asked of that service until a person
// presses: only then their browser goes there. And the camera of a telephone, straight into the record.
import { changed } from "tracker/hooks";
import { html, icon, toast } from "tracker/base";
import { api, attempt, canEdit, serviceAddress, upload } from "tracker/api";

const NUMBER = /^[\w-]{5,40}$/;
const known = (id, make) => (NUMBER.test(id || "") ? make(id) : "");

// The address to show inside, built anew from the number of the picture: nothing of a strange link goes on.
export function showAddress(href) {
  let link = null;
  try {
    link = new URL(href);
  } catch {
    return null;
  }
  const host = link.hostname.replace(/^(www|m)\./, "");
  const parts = link.pathname.split("/").filter(Boolean);
  if (link.protocol !== "https:") {
    return null;
  }
  const make = { "youtube.com": () => known(["shorts", "live", "embed"].includes(parts[0]) ? parts[1] : link.searchParams.get("v"), id => `https://www.youtube-nocookie.com/embed/${id}`), "youtu.be": () => known(parts[0], id => `https://www.youtube-nocookie.com/embed/${id}`),
    "vimeo.com": () => (/^\d+$/.test(parts[0] || "") ? `https://player.vimeo.com/video/${parts[0]}?dnt=1` : ""), "loom.com": () => (parts[0] === "share" ? known(parts[1], id => `https://www.loom.com/embed/${id}`) : ""),
    "figma.com": () => (["file", "design", "proto", "board"].includes(parts[0]) ? known(parts[1], id => `https://embed.figma.com/${parts[0] === "file" ? "design" : parts[0]}/${id}?embed-host=studio${/^[\d:-]{1,40}$/.test(link.searchParams.get("node-id") || "") ? `&node-id=${link.searchParams.get("node-id")}` : ""}`) : "") }[host];
  const address = make?.() || "";
  return address ? { address, words: host === "figma.com" ? "Показать макет" : "Показать видео", title: host } : null;
}

export function offerShows(layer) {
  for (const link of layer.querySelectorAll("section.text a[href^='https:']")) {
    const show = link.dataset.shown ? null : showAddress(link.href);
    if (show) {
      link.dataset.shown = "1";
      link.insertAdjacentHTML("afterend", html` <button type="button" class="ghost small" data-card="show-link" data-address="${show.address}" data-title="${show.title}">${show.words}</button>`.text);
    }
  }
}

function openShow({ address, title }) {
  const button = document.querySelector(`#card [data-card=show-link][data-address="${CSS.escape(address)}"], [data-card=show-link][data-address="${CSS.escape(address)}"]`);
  const frame = Object.assign(document.createElement("iframe"), { src: address, title, className: "ls-frame", allowFullscreen: true, referrerPolicy: "strict-origin-when-cross-origin" });
  frame.sandbox = "allow-scripts allow-same-origin allow-popups allow-presentation";
  button.replaceWith(frame);
}

const camera = item => html`<label class="ghost onlyphone ls-camera">${icon("art", 16)} Снять<input type="file" accept="image/*" capture="environment" class="im-hidden" data-camera="${item.code}"></label>
  <label class="ghost onlyphone ls-camera">${icon("art", 16)} Видео<input type="file" accept="video/*" capture="environment" class="im-hidden" data-camera="${item.code}"></label>`;
export const cameraButton = item => (canEdit() ? camera(item) : "");

export function takeShot(target) {
  if (!target.dataset?.camera) {
    return false;
  }
  attempt(async () => {
    for (const file of target.files) {
      await upload(target.dataset.camera, file);
    }
    changed();
  });
  return true;
}

export const chatLinkButton = item => html`<button type="button" class="ghost" data-card="chat-link" data-code="${item.code}">${icon("link", 16)} Ссылка для чата</button>`;
async function copyChatLink({ code }) {
  const address = serviceAddress((await api("look_link", { code })).path);
  await navigator.clipboard.writeText(address).catch(() => {});
  toast("Скопировано. В чате ссылка покажет название и состояние", { action: "Закрыть такие ссылки", onAction: () => attempt(async () => {
    await api("look_link", { code, remove: true });
    toast("Ссылки больше ничего не показывают");
  }) });
}

export const SHOW_CARD = { "show-link": openShow, "chat-link": copyChatLink };
