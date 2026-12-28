// The site lets a browser keep files for ten minutes. Asking for each file again first means a half-old page never runs; without a
// connection
// the kept files are used as they are. The gate compares this list with the folder.
const FILES = [
  "api.js", "app.js", "asks.js", "blockselect.js", "blockview.js", "comments.js", "csv.js", "dialogs.js", "docx.js", "dom.js",
  "editor.js", "emoji.js", "findbar.js", "formula.js", "highlight.js", "html.js", "html_reader.js", "inline.js", "lines.js",
  "markdown.js", "math.js", "mermaid.js", "page.js", "pagehead.js", "paste.js", "presence.js", "props.js", "publicpage.js",
  "render.js", "rowprops.js", "rows.js", "saving.js", "screens.js", "services.js", "share.js", "shortcuts.js", "side.js", "sources.js",
  "state.js", "table.js", "tablebody.js", "tablecells.js", "tablechart.js", "tablecolumns.js", "tabledata.js", "tablerow.js",
  "tablerules.js", "tabletime.js", "tableview.js", "tableviews.js", "texttools.js", "transfer.js", "widgets.js", "zip.js",
  "live.mjs", "blocks.css", "tables.css", "wiki.css"];

Promise.all(FILES.map(file => fetch(file, { cache: "no-cache" }).catch(() => null))).then(() => {
  document.head.append(...["wiki.css", "blocks.css", "tables.css"]
    .map(href => Object.assign(document.createElement("link"), { rel: "stylesheet", href })));
  // All modules at once instead of level after level of imports.
  document.head.append(...FILES.filter(file => /\.js$/.test(file))
    .map(href => Object.assign(document.createElement("link"), { rel: "modulepreload", href })));
  return import("./app.js");
}).catch(() => {
  document.getElementById("app").textContent = "Вики не открылась. Проверьте связь и обновите страницу.";
});
