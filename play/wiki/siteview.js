// Other sites on a page (spec WK-05, block B1 «Сайты»): a window, a card with the picture of the site, a card that knows the state of a
// task, a mention inside a line, and what is said when a site refuses. Nobody outside learns that a page was read: windows open only after
// a press, pictures and icons of sites come through the service.
import { call, isPublicView, serviceAddress } from "./api.js";
import { button, icon, make } from "./dom.js";
import { inlineTokens } from "./markdown.js";
import { bodyOf, captionOf, emptyBox, sizedBox } from "./mediaview.js";
import { isWebAddress, pictureOf } from "./render.js";

const same = url => url;
const readCalendar = (url, code) => {
  try {
    return `https://calendar.google.com/calendar/embed?src=${encodeURIComponent(atob(code.replace(/-/g, "+").replace(/_/g, "/")))}`;
  } catch {
    return "";
  }
};
// [name, address of a person, address for a window, the hosts that such a window needs]
const SITES = [
  ["YouTube", /^https:\/\/(?:www\.|m\.)?youtube\.com\/watch\?(?:.*&)?v=([\w-]{6,})/,
    id => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`],
  ["YouTube", /^https:\/\/youtu\.be\/([\w-]{6,})/, id => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`],
  ["YouTube", /^https:\/\/(?:www\.)?youtube\.com\/shorts\/([\w-]{6,})/, id => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`],
  ["Vimeo", /^https:\/\/vimeo\.com\/(\d+)/, id => `https://player.vimeo.com/video/${id}`],
  ["Figma", /^(https:\/\/(?:www\.)?figma\.com\/(?:file|design|proto|board)\/.+)$/,
  url => `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(url)}`],
  ["Google Документы",
  /^(https:\/\/docs\.google\.com\/(?:document|spreadsheets|presentation|forms)\/d\/[\w/-]+?)(?:\/(?:edit|view|preview|viewform).*)?$/,
    url => `${url}/preview`],
  ["Google Диск", /^(https:\/\/drive\.google\.com\/file\/d\/[\w-]+)/, url => `${url}/preview`],
  ["Google Карты", /^(https:\/\/www\.google\.com\/maps\/embed\?.+)$/, same],
  ["Google Календарь", /^(https:\/\/calendar\.google\.com\/calendar\/(?:u\/\d+\/)?embed\?.+)$/, same],
  ["Google Календарь", /^(https:\/\/calendar\.google\.com\/calendar\/(?:u\/\d+\/?)?(?:r\/?)?\?(?:.*&)?cid=([\w-]+).*)$/, readCalendar],
  ["Loom", /^https:\/\/www\.loom\.com\/share\/(\w+)/, id => `https://www.loom.com/embed/${id}`],
  ["Sketchfab", /^https:\/\/sketchfab\.com\/3d-models\/(?:[\w-]+-)?(\w{32})/, id => `https://sketchfab.com/models/${id}/embed`],
  ["Spotify", /^https:\/\/open\.spotify\.com\/(track|album|playlist|episode)\/(\w+)/,
  (kind, id) => `https://open.spotify.com/embed/${kind}/${id}`],
  ["CodePen", /^https:\/\/codepen\.io\/([\w-]+)\/pen\/(\w+)/, (who, id) => `https://codepen.io/${who}/embed/${id}?default-tab=result`],
  ["Miro", /^https:\/\/miro\.com\/app\/board\/([\w=%-]+)/, id => `https://miro.com/app/live-embed/${id}/`],
  ["X", /^https:\/\/(?:www\.|mobile\.)?(?:twitter|x)\.com\/\w+\/status\/(\d+)/,
  id => `https://platform.twitter.com/embed/Tweet.html?id=${id}`],
  ["Typeform", /^(https:\/\/[\w-]+\.typeform\.com\/to\/\w+)/, same],
  ["Whimsical", /^https:\/\/whimsical\.com\/(?:embed\/)?(?:[\w-]*-)?([A-Za-z\d]{18,24})(?:[@?#].*)?$/,
  id => `https://whimsical.com/embed/${id}`],
  ["Framer", /^(https:\/\/[\w-]+\.framer\.(?:app|website|media)(?:\/.*)?)$/, same],
  ["TikTok", /^https:\/\/www\.tiktok\.com\/@[\w.-]+\/video\/(\d+)/, id => `https://www.tiktok.com/embed/v2/${id}`],
  ["SoundCloud", /^(https:\/\/soundcloud\.com\/[\w-]+\/[\w/-]+)/, url => `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}`],
];
const FRAME_HOSTS = ["www.youtube-nocookie.com", "player.vimeo.com", "www.figma.com", "docs.google.com", "drive.google.com",
  "www.google.com",
  "calendar.google.com", "www.loom.com", "sketchfab.com", "open.spotify.com", "codepen.io", "miro.com", "platform.twitter.com",
  "*.typeform.com",
  "whimsical.com", "*.framer.app", "*.framer.website", "*.framer.media", "www.tiktok.com", "w.soundcloud.com"];
export const SITE_NAMES = [...new Set(SITES.map(([name]) => name)), "GitHub Gist", "PDF"].join(", ");
// These sites are drawn by the page itself from what the service reads.
const LIVE = /^https:\/\/(?:github\.com\/[\w.-]+\/[\w.-]+(?:\/(?:issues|pull)\/\d+.*|\/?)$|gitlab\.com\/.+\/-\/(?:issues|merge_requests)\/\d+)/;
const GIST = /^https:\/\/gist\.github\.com\/(?:[\w-]+\/)?[0-9a-f]{20,40}/;
const LIVE_MS = 5 * 60000;

export function frameAddress(url) {
  for (const [, rule, write] of SITES) {
    const match = url.match(rule);
    if (match) {
      return write(...match.slice(1));
    }
  }
  return "";
}
export const hostName = url => (URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : url);
export const isPdfAddress = url => isWebAddress(url) && /\.pdf$/i.test(URL.canParse(url) ? new URL(url).pathname : "");

// ---------------- which sites may open ----------------
let allowedHosts = null;
// The list of the owner is read once; then the page closes itself for every other site, before the first window opens.
export function prepareFrames() {
  allowedHosts ??= call("embed_sites").then(({ hosts }) => hosts).catch(() => []).then(hosts => {
    const own = serviceAddress() || location.origin;
    document.head.append(make("meta", { "http-equiv": "Content-Security-Policy",
      content: `frame-src 'self' ${[...FRAME_HOSTS, ...hosts].map(host => `https://${host}`).join(" ")} ${own}` }));
    return hosts;
  });
  return allowedHosts;
}
// A window of our own address with allow-same-origin would read the sign-in of the person: it gets an origin of nobody.
export const rightsFor = address => `allow-scripts allow-popups allow-forms allow-presentation${
  new URL(address, location.href).origin === location.origin ? "" : " allow-same-origin"}`;
const fits = (host, rule) => (rule.startsWith("*.") ? host.endsWith(rule.slice(1)) : host === rule || host === `www.${rule}`);
async function ownFrame(url) {
  const hosts = await prepareFrames();
  return isWebAddress(url) && url.startsWith("https:") && hosts.some(rule => fits(new URL(url).hostname, rule)) ? url : "";
}

// ---------------- a window ----------------
const actionsFor = (row, host, url) => make("div", { class: "embed-actions" },
  make("a", { class: "quiet-link", href: url, target: "_blank", rel: "noopener noreferrer", text: "Открыть сайт",
  data: { role: "site-open" } }),
  host.canEdit() && host.changeAddress ? button("Заменить адрес", () => host.changeAddress(row),
  { class: "quiet-link", data: { role: "site-address" } }) : null);

function refusedCard(row, host, url, reason) {
  return make("div", { class: "embed-refused", data: { role: "site-refused" } }, make("b", { text: hostName(url) }),
    make("p", { class: "soft", text: reason }),
    actionsFor(row, host, url));
}

export function drawEmbed(row, host) {
  const { plain: [url = ""], pairs } = bodyOf(row);
  if (!url) {
    return emptyBox("frame", "Вставьте адрес сайта");
  }
  if (GIST.test(url) && !isPublicView()) {
    return drawLive(row, host, url);
  }
  const box = make("figure", { class: "embed" });
  if (!isWebAddress(url)) {
    box.append(make("div", { class: "embed-cover" }, icon("frame"), make("b", { text: url }),
      make("small", { text: "Это не адрес сайта" })));
    return box;
  }
  const height = Math.min(1600, Math.max(120, Number(row.attributes?.height || pairs.height) || 380));
  const open = async address => {
    await prepareFrames();
    const frame = make("iframe", { src: address, title: pairs.title || hostName(url), allowfullscreen: true, loading: "lazy",
      sandbox: rightsFor(address),
      referrerpolicy: "strict-origin-when-cross-origin" });
    frame.style.height = `${height}px`;
    box.replaceChildren(sizedBox(row, host, frame, { tall: frame }), ...[captionOf(pairs.caption)].filter(Boolean),
      actionsFor(row, host, url));
    // A browser does not tell a page that a site refused its window: the service asks the site and says it.
    const answer = navigator.onLine ? await call("site_frame", { url: address }).catch(() => ({ allowed: true })) : { allowed: false,
      reason: "Нет связи" };
    if (!answer.allowed) {
      box.replaceChildren(refusedCard(row, host, url, answer.reason));
    }
  };
  const cover = address => make("button", { type: "button", class: "embed-cover", onclick: () => open(address) }, icon("play"),
    make("b", { text: pairs.title || hostName(url) }), make("small", { text: `Нажмите, чтобы открыть ${hostName(url)}` }));
  const known = frameAddress(url);
  if (known) {
    box.append(cover(known));
  } else {
    const outside = make("a", { class: "embed-cover", href: url, target: "_blank", rel: "noopener noreferrer" }, icon("frame"),
      make("b", { text: hostName(url) }),
      make("small", { text: "Этого сайта нет в списке: откроется в новой вкладке. Список ведёт владелец" }));
    box.append(outside);
    ownFrame(url).then(address => address && outside.isConnected && outside.replaceWith(cover(address)));
  }
  box.append(...[captionOf(pairs.caption)].filter(Boolean));
  return box;
}

// ---------------- cards ----------------
// Asked again every five minutes while the card stands on the screen.
function keepFresh(box, work) {
  work();
  const timer = setInterval(() => {
    if (!box.isConnected) {
      clearInterval(timer);
    } else if (!document.hidden) {
      work();
    }
  }, LIVE_MS);
}

function drawLive(row, host, url) {
  const title = make("b", { text: bodyOf(row).pairs.title || hostName(url) });
  const state = make("span", { class: "chip back-gray", text: "…", data: { role: "live-state" } });
  const note = make("small", { text: hostName(url), data: { role: "live-note" } });
  const files = make("div", { class: "live-files" });
  const box = make(
    "div", { class: "live-place" }, make("a", { class: "bookmark is-live", href: url, target: "_blank", rel: "noopener noreferrer" },
    make("span", { class: "live-head" }, state, title), note), files);
  keepFresh(box, async () => {
    try {
      const card = await call("live_card", { url });
      title.textContent = card.title || title.textContent;
      state.textContent = card.problem || card.state || "";
      state.className = `chip back-${card.problem ? "yellow" : card.colour || "gray"}`;
      state.hidden = !state.textContent;
      const time = card.updated ? new Date(card.updated).toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" }) : "";
      note.textContent = [card.text, card.who, card.problem && card.state ? `было: ${card.state}` : "", time ? `на ${time}` : "",
        card.needs_key ? "для закрытых задач нужен ключ: его ставит владелец" : "", hostName(url)].filter(Boolean).join(" · ");
      files.replaceChildren(
        ...(card.files || []).map(file => make("div", { class: "code" },
        make("div", { class: "code-head" }, make("span", { text: file.name })),
        make("pre", {}, make("code", { class: "words", text: file.text })))));
    } catch (error) {
      state.textContent = error.isOffline ? "нет связи" : "больше не обновляется";
      state.className = "chip back-yellow";
    }
  });
  return box;
}

export function drawBookmark(row, host) {
  const { plain, pairs } = bodyOf(row);
  const url = plain.find(isWebAddress) || "";
  if (!url) {
    return emptyBox("bookmark", "Вставьте адрес сайта");
  }
  if (!isPublicView() && (LIVE.test(url) || GIST.test(url))) {
    return drawLive(row, host, url);
  }
  const [picture] = plain.flatMap(line => inlineTokens(line)).filter(token => token.kind === "image");
  return make("a", { class: `bookmark ${picture ? "has-picture" : ""}`, href: url, target: "_blank", rel: "noopener noreferrer" },
    make("span", { class: "bookmark-words" }, make("b", { text: pairs.title || hostName(url) }), pairs.text
    ? make("span", { text: pairs.text }) : null,
      make("small", { text: hostName(url) })), picture ? pictureOf(picture.target, "", host.context) : null);
}

// ---------------- the icon and the words of a site ----------------
const icons = new Map();
const previews = new Map();
function iconOf(host) {
  if (isPublicView()) {
    return Promise.resolve("");
  }
  if (!icons.has(host)) {
    icons.set(host, call("site_icon", { host }).then(({ type, data }) => (data
      ? URL.createObjectURL(new Blob([Uint8Array.from(atob(data), letter => letter.charCodeAt(0))], { type })) : "")).catch(() => ""));
  }
  return icons.get(host);
}
// Puts the icon of the site into a place that shows a plain sign until it comes.
export const showSiteIcon = (place, url) => iconOf(new URL(url).hostname).then(address => address
  && place.replaceChildren(make("img", { src: address, alt: "", class: "site-icon", draggable: "false" })));
export function sitePreview(url) {
  if (!previews.has(url)) {
    previews.set(url, call("link_preview", { url }).catch(() => ({ title: "", text: "" })));
  }
  return previews.get(url);
}
