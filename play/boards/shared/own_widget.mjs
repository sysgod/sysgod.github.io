// A widget somebody wrote (catalogue "custom-widgets-safe", "custom-widgets-table"): one page of HTML that runs in a frame of nobody. It
// gets
// what the board gives it and nothing else: no key of the person, no storage, no internet. See own_widgets.mjs for the frame itself.
import { rowsOf } from "./widget_table.mjs";
import { dataOf, readSet, textOfValue, valueOf } from "./records.mjs";

export const WIDGET_LIMITS = { body: 100000, name: 80, state: 5000, rows: 500 };
export const TABLES = ["table", "dataview"];

// Nothing may be loaded and nothing sent: pictures and letters only out of the text of the widget itself.
export const WIDGET_POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; "
  + "media-src data: blob:; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; object-src 'none'; form-action 'none'; "
  + "base-uri 'none'; webrtc 'block'";

export const WIDGET_RIGHTS = "allow-scripts";

// The words of the board in the language of the widget: `board.onData(({ rows, table, state, canEdit, isDark }) => …)`,
// `board.save(state)`.
const BRIDGE = `<script>(() => {
  const listeners = [];
  let last = null;
  let port = null;
  for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "WebTransport"]) {
    try { Object.defineProperty(window, name, { value: undefined }); } catch {}
  }
  const board = {
    onData(run) { listeners.push(run); if (last) { run(last); } },
    save(state) { port?.postMessage({ kind: "save", state }); },
  };
  Object.defineProperty(window, "board", { value: Object.freeze(board) });
  window.addEventListener("message", event => {
    if (event.source !== window.parent || event.data?.kind !== "board-widget" || !event.ports[0] || port) { return; }
    [port] = event.ports;
    port.onmessage = ({ data }) => { last = data; listeners.forEach(run => run(data)); };
    port.postMessage({ kind: "ready" });
  });
})();</` + "script>";

export function widgetPage(body) {
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${WIDGET_POLICY}">`
    + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><style>html{color-scheme:light dark}body{margin:12px;font:16px/1.4 "
    + `system-ui,sans-serif}button{min-height:44px}</style>${BRIDGE}</head><body>${body}</body></html>`;
}

// The page of the widget lies in a frame inside of a frame: the outer one is ours, and its policy forbids the inner one to go to any
// address, so
// the widget cannot carry the rows of the table away by changing its own address. The outer frame hands the port on and tells when the
// inner
// one has gone somewhere all the same.
const inAttribute = text => text.replaceAll("&", "&amp;").replaceAll("\"", "&quot;");
const KEEPER = `<script>(() => {
  let port = null;
  let isLoaded = false;
  const inner = document.querySelector("iframe");
  const give = () => { if (port && isLoaded) { inner.contentWindow.postMessage({ kind: "board-widget" }, "*", [port]); port = null; } };
  window.keep = () => {
    if (isLoaded) { inner.remove(); window.parent.postMessage({ kind: "board-widget-left" }, "*"); return; }
    isLoaded = true;
    give();
  };
  window.addEventListener("message", event => {
    if (event.source === window.parent && event.data?.kind === "board-widget" && event.ports[0]) { [port] = event.ports; give(); }
  });
})();</` + "script>";

export function widgetFrame(body) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${WIDGET_POLICY}"><style>`
    + "html,body,iframe{margin:0;width:100%;height:100%;border:0;display:block;overflow:hidden}</style></head><body>"
    + `<iframe title="Виджет" sandbox="${WIDGET_RIGHTS}" referrerpolicy="no-referrer" onload="keep()" srcdoc="${inAttribute(widgetPage(body))}"></iframe>`
    + `${KEEPER}</body></html>`;
}

// The rows of the table the widget is joined to: words of the cells, the first row holds the titles.
export function rowsFor(object, objects) {
  const table = objects.get(object.widgetTable);
  if (table?.type === "table") {
    return rowsOf(table).slice(0, WIDGET_LIMITS.rows);
  }
  const data = table?.type === "dataview" ? dataOf(table.source, objects) : null;
  if (!data?.set) {
    return [];
  }
  const { fields } = readSet(data.set);
  return [["Название", ...fields.map(field => String(field.title))], ...data.records.slice(0, WIDGET_LIMITS.rows).map(record =>
    [record.text || "", ...fields.map(field => textOfValue(valueOf(record, field, data.set), field, data.set))])];
}

export const EXAMPLE = `<h3 id="name">Таблица столбцами</h3>
<div id="bars"></div>
<script>
board.onData(({ rows }) => {
  const bars = document.getElementById("bars");
  const lines = rows.slice(1).map(([name, value]) => ({ name, value: Number(String(value).replace(",", ".")) || 0 }));
  const most = Math.max(1, ...lines.map(line => line.value));
  bars.replaceChildren(...lines.map(line => {
    const row = document.createElement("p");
    const bar = document.createElement("div");
    bar.style.cssText = "height:14px;border-radius:7px;background:#1c7ed6;width:" + line.value / most * 100 + "%";
    row.append(line.name + ": " + line.value, bar);
    return row;
  }));
});
</` + "script>";
