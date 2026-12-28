// The site lets a browser keep files for ten minutes. Asking for each file again first means a half-old page never runs; without a
// connection
// the kept files are used as they are.
const FILES = ["app.js", "api.js", "dom.js", "dialogs.js", "editor.js", "render.js", "tableview.js", "markdown.js", "table.js",
  "lines.js", "wiki.css"];

Promise.all(FILES.map(file => fetch(file, { cache: "no-cache" }).catch(() => null))).then(() => {
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = "wiki.css";
  document.head.append(style);
  return import("./app.js");
}).catch(() => {
  document.getElementById("app").textContent = "Вики не открылась. Проверьте связь и обновите страницу.";
});
