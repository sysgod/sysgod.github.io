// A page of a stranger in a closed frame. Two frames, one in another: the outer one is ours and holds the policy, the inner one holds the
// page. The inner one inherits the policy, and its own steps to another address are forbidden by `frame-src` of the outer one, which a page
// could not be stopped from by its own policy. Neither has an origin: no sign-in, no storage, no way to read the boards. A leaf.
const REPLACEMENT = { "&": "&amp;", "<": "&lt;", "\"": "&quot;" };
const inAttribute = text => String(text).replace(/[&<"]/g, letter => REPLACEMENT[letter]);

export const CLOSED_RIGHTS = "allow-scripts allow-forms";
const SITE = /^([a-z0-9-]+\.)+[a-z]{2,}$/;

// sites: names from the rule of the studio. Without them nothing leaves the frame and nothing comes in.
export function closedPolicy(sites = []) {
  const from = sites.filter(site => SITE.test(site)).slice(0, 60).flatMap(site => [`https://${site}`, `https://*.${site}`]).join(" ");
  const also = from ? ` ${from}` : "";
  return ["default-src 'none'", `script-src 'unsafe-inline' 'unsafe-eval'${also}`, `style-src 'unsafe-inline'${also}`, `img-src data: blob:${also}`,
    `font-src data:${also}`, `media-src data: blob:${also}`, from ? `connect-src ${from}` : "connect-src 'none'", "form-action 'none'", "base-uri 'none'",
    "frame-src 'none'", "worker-src 'none'", "object-src 'none'", "manifest-src 'none'", "webrtc 'block'"].join("; ");
}

// The words of the outer frame for `srcdoc`.
export function closedPage(html, { sites = [], title = "Страница" } = {}) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${inAttribute(closedPolicy(sites))}">`
    + "<meta name=\"referrer\" content=\"no-referrer\"><meta http-equiv=\"x-dns-prefetch-control\" content=\"off\">"
    + "<style>html, body, iframe { margin: 0; border: 0; width: 100%; height: 100%; display: block; overflow: hidden; background: #ffffff; }</style></head>"
    + `<body><iframe sandbox="${CLOSED_RIGHTS}" referrerpolicy="no-referrer" title="${inAttribute(title)}" srcdoc="${inAttribute(html)}"></iframe></body></html>`;
}
