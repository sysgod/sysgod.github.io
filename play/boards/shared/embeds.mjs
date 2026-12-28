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

function google({ pathname }) {
  const [, kind, id] = pathname.match(/^\/(document|spreadsheets|presentation)\/(?:u\/\d+\/)?d\/([\w-]{20,100})/) || [];
  const look = kind === "presentation" ? "embed" : "preview";
  return id ? { name: GOOGLE_KIND[kind], frame: `https://docs.google.com/${kind}/d/${id}/${look}` } : null;
}

function googleDrive({ pathname }) {
  const [, id] = pathname.match(/^\/file\/d\/([\w-]{20,100})/) || [];
  return id ? { name: "Google Диск", frame: `https://drive.google.com/file/d/${id}/preview` } : null;
}

const SITES = { "youtube.com": youTube, "youtu.be": youTube, "vimeo.com": vimeo, "player.vimeo.com": vimeo, "loom.com": loom,
  "figma.com": figma,
  "docs.google.com": google, "drive.google.com": googleDrive };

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
  return Object.hasOwn(SITES, host) ? SITES[host]({ hostname: host, pathname: address.pathname, searchParams: address.searchParams,
    href: address.href })
    : null;
}
