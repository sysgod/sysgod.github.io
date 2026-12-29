// Which pages of other sites may open right on a board. The address of the frame is always built here from the known parts of the given
// one, so a board can never carry a frame of any other site. Everything else is an ordinary link.
const FIRST = /^\/([\w-]+)/;
const GOOGLE_KIND = { document: "Документ Google", spreadsheets: "Таблица Google", presentation: "Презентация Google" };

function youTube({ hostname, pathname, searchParams }) {
  const [, kind, name] = pathname.split("/");
  const id = hostname === "youtu.be" ? kind : ["shorts", "embed", "live"].includes(kind) ? name : searchParams.get("v");
  const seconds = parseInt(searchParams.get("t") || searchParams.get("start") || "0", 10) || 0;
  return /^[\w-]{11}$/.test(id || "") ? { name: "YouTube", isVideo: true,
    frame: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0${seconds ? `&start=${seconds}` : ""}` } : null;
}

function vimeo({ pathname }) {
  const [, id] = pathname.match(/\/(\d{5,12})(?:\/|$)/) || [];
  return id ? { name: "Vimeo", isVideo: true, frame: `https://player.vimeo.com/video/${id}?autoplay=1` } : null;
}

function loom({ pathname }) {
  const [, id] = pathname.match(/^\/(?:share|embed)\/([0-9a-f]{32})/) || [];
  return id ? { name: "Loom", isVideo: true, frame: `https://www.loom.com/embed/${id}?autoplay=1` } : null;
}

function figma(address) {
  const [, kind] = address.pathname.match(FIRST) || [];
  const isKnown = ["file", "design", "proto", "board", "slides"].includes(kind);
  return isKnown ? { name: "Figma", frame: `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(address.href)}` } : null;
}

function googleForm({ pathname }) {
  const [, id] = pathname.match(/^\/forms\/d\/(e\/[\w-]{20,100}|[\w-]{20,100})(?:\/|$)/) || [];
  return id ? { name: "Форма Google", frame: `https://docs.google.com/forms/d/${id}/viewform?embedded=true` } : null;
}

function googleCalendar({ searchParams }) {
  const [source, packed] = [searchParams.get("src"), searchParams.get("cid")];
  let name = source || "";
  try {
    name ||= packed ? atob(packed.replace(/-/g, "+").replace(/_/g, "/")) : "";
  } catch (error) {
    return null;
  }
  return /^[\w.+#%-]+@[\w.-]+$/.test(name) ? { name: "Календарь Google",
    frame: `https://calendar.google.com/calendar/embed?src=${encodeURIComponent(name)}` } : null;
}

function googleMap({ pathname, searchParams }) {
  const [, , place = ""] = pathname.match(/^\/maps(\/(?:place|search)\/([^/]{1,200}))?/) || [];
  const [, spot = "", zoom = ""] = pathname.match(/@(-?[\d.]{1,20},-?[\d.]{1,20}),([\d.]{1,5})z/) || [];
  let words = searchParams.get("q") || "";
  try {
    words ||= decodeURIComponent(place.replace(/\+/g, " "));
  } catch (error) {
    return null;
  }
  const look = new URLSearchParams({ q: words || spot, ...(spot ? { ll: spot, z: String(Math.round(zoom)) } : {}), output: "embed" });
  return /^\/maps(\/|$)/.test(pathname) && (words || spot) ? { name: "Карта Google", frame: `https://maps.google.com/maps?${look}` } : null;
}

function google(address) {
  const { pathname } = address;
  if (pathname.startsWith("/forms/")) {
    return googleForm(address);
  }
  const [, kind, id] = pathname.match(/^\/(document|spreadsheets|presentation)\/(?:u\/\d+\/)?d\/([\w-]{20,100})/) || [];
  const look = kind === "presentation" ? "embed" : "preview";
  return id ? { name: GOOGLE_KIND[kind], frame: `https://docs.google.com/${kind}/d/${id}/${look}` } : null;
}

function googleDrive({ pathname }) {
  const [, id] = pathname.match(/^\/file\/d\/([\w-]{20,100})/) || [];
  return id ? { name: "Google Диск", frame: `https://drive.google.com/file/d/${id}/preview` } : null;
}

// Sites whose frame is the same address with one known part moved: [name, what the path must be, the address of the frame].
const PLAIN = {
  "canva.com": ["Canva", /^\/design\/([\w-]{8,40}\/[\w-]{8,60})\/(?:view|watch)/,
    part => `https://www.canva.com/design/${part}/view?embed`],
  "airtable.com": ["Airtable", /^\/(?:embed\/)?((?:app\w{14}\/)?shr\w{14})/, part => `https://airtable.com/embed/${part}`],
  "miro.com": ["Miro", /^\/app\/(?:board|live-embed)\/([\w-]{8,30}=?)/, part => `https://miro.com/app/live-embed/${part}/`],
  "codepen.io": ["CodePen", /^\/([\w-]{1,60}\/)(?:pen|embed|full)\/(\w{4,40})/, (user, pen) => `https://codepen.io/${user}embed/${pen}`],
  "sketchfab.com": ["Sketchfab", /^\/(?:3d-models\/[\w-]*?|models\/)([0-9a-f]{32})/, part => `https://sketchfab.com/models/${part}/embed`],
  "open.spotify.com": ["Spotify", /^\/(?:intl-\w+\/)?(?:embed\/)?((?:track|album|playlist|episode|show)\/\w{22})/,
    part => `https://open.spotify.com/embed/${part}`],
  "ted.com": ["TED", /^\/talks\/([a-z0-9_]{3,150})/, part => `https://embed.ted.com/talks/${part}`],
  "dailymotion.com": ["Dailymotion", /^\/video\/(\w{5,12})/, part => `https://geo.dailymotion.com/player.html?video=${part}`],
  "rutube.ru": ["RuTube", /^\/(?:video|play\/embed)\/([0-9a-f]{32})/, part => `https://rutube.ru/play/embed/${part}`],
  "trello.com": ["Trello", /^\/b\/(\w{8})/, part => `https://trello.com/b/${part}.html`],
  "prezi.com": ["Prezi", /^\/(?:view|p)\/([\w-]{8,40})/, part => `https://prezi.com/view/${part}/embed`],
  "lucid.app": ["Lucid", /^\/documents\/(?:embedded|view)\/([0-9a-f-]{36})/, part => `https://lucid.app/documents/embedded/${part}`],
  "whimsical.com": ["Whimsical", /^\/(?:embed\/)?(?:[\w-]*-)?([1-9A-HJ-NP-Za-km-z]{16,24})/, part => `https://whimsical.com/embed/${part}`],
};
const VIDEOS = ["TED", "Dailymotion", "RuTube"];

function plainSite(host, pathname) {
  const [name, pattern, frameOf] = PLAIN[host];
  const [, ...parts] = pathname.match(pattern) || [];
  return parts.length ? { name, frame: frameOf(...parts), ...(VIDEOS.includes(name) ? { isVideo: true } : {}) } : null;
}

const SITES = { "youtube.com": youTube, "youtu.be": youTube, "vimeo.com": vimeo, "player.vimeo.com": vimeo, "loom.com": loom,
  "figma.com": figma,
  "docs.google.com": google, "drive.google.com": googleDrive, "calendar.google.com": googleCalendar, "google.com": googleMap,
  "maps.google.com": address => googleMap({ ...address, pathname: address.pathname.startsWith("/maps") ? address.pathname : "/maps" }) };

// { name, frame, isVideo? } or null.
export function embedOf(text) {
  let address;
  try {
    address = new URL(text);
  } catch (error) {
    return null;
  }
  if (!/^https?:$/.test(address.protocol) || address.port || address.username) {
    return null;
  }
  const host = address.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  if (Object.hasOwn(PLAIN, host)) {
    return plainSite(host, address.pathname);
  }
  return Object.hasOwn(SITES, host) ? SITES[host]({ hostname: host, pathname: address.pathname, searchParams: address.searchParams,
    href: address.href })
    : null;
}

// ---------------------------------------------------------------- our own boards and any other page

const HOME = "sysgod.github.io";
const LOCAL = ["127.0.0.1", "localhost"];

// A page of our own address may never stand in a frame as a stranger: it would read what this browser keeps for the boards.
export const isHomePage = ({ hostname }) => hostname.toLowerCase().replace(/\.$/, "") === HOME;

// A board of ours in a frame: the page builds its address itself and opens it with the rights of whoever looks.
export function homeFrameOf(text) {
  let address;
  try {
    address = new URL(text);
  } catch (error) {
    return null;
  }
  const isOurs = isHomePage(address) || LOCAL.includes(address.hostname);
  const [, board, object = ""] = address.hash.match(/^#\/(b_[0-9a-f]{12})(?:\/(o_[0-9a-f]{12}))?$/) || [];
  return isOurs && board && (/\/boards\/(?:index\.html)?$/.test(address.pathname) || !isHomePage(address))
    ? { name: "Доска", isHome: true, board, object } : null;
}

// Any page over https with a public name. Whether it lets itself be shown is asked by the operation page_look.
export function pageFrameOf(text) {
  let address;
  try {
    address = new URL(text);
  } catch (error) {
    return null;
  }
  const host = address.hostname.toLowerCase().replace(/\.$/, "");
  const isPublic = host.includes(".") && !/^[\d.]+$/.test(host) && !host.startsWith("[")
    && !/\.(local|localhost|internal|intranet|lan|home|corp|test|invalid|arpa)$/.test(host);
  const isPlain = address.protocol === "https:" && !address.port && !address.username && !address.password;
  return isPlain && isPublic && !isHomePage(address) ? { name: host.replace(/^www\./, ""), isPage: true, frame: address.href } : null;
}

// What a card of the kind "embed" opens.
export const frameOf = text => embedOf(text) || homeFrameOf(text) || pageFrameOf(text);
