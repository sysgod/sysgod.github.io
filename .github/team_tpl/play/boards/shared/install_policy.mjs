// Files that make the browsers of a whole office install the page as an app: policy WebAppInstallForceList of Chrome and Edge.
// Whoever looks after the computers applies them; the page and the service only write them.
const BROWSERS = [["Chrome", "Google\\Chrome", "com.google.Chrome", "/etc/opt/chrome/policies/managed"],
  ["Edge", "Microsoft\\Edge", "com.microsoft.Edge", "/etc/opt/edge/policies/managed"]];
const POLICY = "WebAppInstallForceList";

const quoted = text => `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
const forXml = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

export function installFiles(url) {
  let page;
  try {
    page = new URL(url);
  } catch {
    page = null;
  }
  if (!page || !["https:", "http:"].includes(page.protocol)) {
    throw new Error("Нужен адрес страницы Досок, https://…");
  }
  page.hash = "";
  const app = { url: page.href, default_launch_container: "window", create_desktop_shortcut: true };
  const registry = value => ["Windows Registry Editor Version 5.00", "", ...BROWSERS.flatMap(([, key]) =>
    [`[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\${key}]`, `"${POLICY}"=${value}`, ""])].join("\r\n");
  const settings = `    <key>${POLICY}</key>\n    <array>\n      <dict>\n        <key>url</key><string>${forXml(app.url)}</string>\n`
    + "        <key>default_launch_container</key><string>window</string>\n"
    + "        <key>create_desktop_shortcut</key><true/>\n"
    + "      </dict>\n    </array>";
  return [
    { name: "boards-install-windows.reg", system: "Windows", text: registry(quoted(JSON.stringify([app]))),
      about: "Запустить от имени администратора или раздать групповой политикой. "
        + "Если в политике уже есть другие приложения, впишите Доски к ним: файл заменяет весь список" },
    { name: "boards-remove-windows.reg", system: "Windows", text: registry("-"), about: "Убирает приложение и весь список политики" },
    ...BROWSERS.map(([browser, , domain]) => ({ name: `${domain}.plist`, system: "macOS", about: `Профиль управления для ${browser}`,
      text: `<?xml version="1.0" encoding="UTF-8"?>\n`
        + `<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n`
        + `<plist version="1.0">\n  <dict>\n${settings}\n  </dict>\n</plist>\n` })),
    { name: "boards-install-linux.json", system: "Linux", text: `${JSON.stringify({ [POLICY]: [app] }, null, 2)}\n`,
      about: `Положить в ${BROWSERS.map(([, , , folder]) => folder).join(" или ")}` },
  ];
}
