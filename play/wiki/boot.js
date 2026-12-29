// The site lets a browser keep files for ten minutes. Asking for each file again first means a half-old page never runs; without a
// connection
// the kept files are used as they are. The gate compares this list with the folder.
const FILES = [
  "across.js", "actions.js", "api.js", "app.js", "asks.js", "blockextras.js", "blockselect.js", "blockview.js", "columnsettings.js", "comments.js", "csv.js", "cursors.js", "customcode.js", "customblock.js", "customeditor.js", "customtools.js", "helperline.js", "meeting.js", "tablekeys.js", "datewindow.js", "diagramview.js", "datewords.js", "dialogs.js", "dom.js", "dropfiles.js",
  "editor.js", "emoji.js", "findbar.js", "formula.js", "formula_help.js", "formulaeditor.js", "help.js", "highlight.js", "history.js", "html.js", "html_reader.js", "inline.js", "linkcard.js", "lines.js", "links.js",
  "markdown.js", "math.js", "mediatools.js", "mediaview.js", "mermaid.js", "mermaid_more.js", "numbers.js", "oldtext.js", "page.js", "pagebuttons.js", "pagehead.js", "paste.js", "plaintable.js", "plaintableview.js", "presence.js", "props.js", "publicpage.js",
  "render.js", "rowlayout.js", "rowprops.js", "rows.js", "saving.js", "schedule.js", "screens.js", "services.js", "share.js", "shortcuts.js", "side.js", "sitetools.js", "siteview.js", "slashcommands.js", "slides.js", "sources.js", "splittext.js",
  "state.js", "table.js", "tablebody.js", "tablecells.js", "tablechart.js", "chartdraw.js", "chartimage.js", "tablecolumns.js", "tablecsv.js", "tabledata.js", "tabledates.js", "tablefiles.js", "tablelayout.js", "tablemove.js", "tablenumbers.js", "tablerow.js",
  "tablerules.js", "tableschedule.js", "tablesteps.js", "tabletemplates.js", "tabletime.js", "tableverify.js", "tableview.js", "tableviews.js", "tablework.js", "textplaces.js", "texttools.js", "synced.js", "tabs.js", "theme.js", "transfer.js", "uploads.js", "tiff.js", "widgets.js", "wordtools.js", "worklinks.js", "zip.js",
  "covers.js", "finder.js", "folderpick.js", "gallery.js", "homepage.js", "library.js", "pageextra.js", "tablelimits.js", "visitor.js", "inbox.js", "spacewindow.js", "ownclock.js", "ownlook.js", "settingswindow.js", "people.js", "direction.js", "following.js", "letterfield.js", "manydesks.js", "opentabs.js", "suggesting.js", "talkfield.js", "talkpanel.js", "otherplace.js", "peoplelists.js", "tableaccess.js", "pagelist.js", "places_menu.js", "readonly.js", "rowarchive.js", "shelf.js", "sideactions.js", "sidebar.js", "sideframe.js", "crumbs.js", "startpanel.js", "emojimore.js", "settings.js", "signpick.js", "signs.js", "signset.js", "signview.js", "pages.css",
  "basedialogs.js", "dashboard.js", "formsettings.js", "forms.js", "fills.js", "drafts.js", "table_check.js", "askhelper.js", "tableai.js", "assistant.mjs", "formfill.js", "formpage.js", "formbuilder.js", "formshare.js", "newbase.js", "tablesets.js", "tablecalendar.js", "tablecards.js", "tablefeed.js", "tableform.js", "tablemap.js", "mapview.js", "places.js", "tableplace.js", "worldmap.js", "tableperiods.js",
  "tablerange.js", "viewkinds.js", "viewmemory.js", "viewsettings.js", "viewtabs.js", "views.css",
  "calendar.js", "calendar_book.js", "calendar_call.js", "calendar_dialogs.js", "calendar_event.js", "calendar_grid.js", "calendar_keys.js", "calendar_links.js",
  "calendar_month.js", "calendar_remind.js", "calendar_side.js", "calendar_state.js", "calendar_time.js", "call.mjs", "install.mjs", "calendar.css",
  "admin.js", "apidocs.js", "clippage.js", "clipshare.js", "datasources.js", "deskparts.js", "devmode.js", "pagenumbers.js", "programs.js", "scriptdesk.js", "sharemore.js", "sitesettings.js",
  "bring.js", "unpack.js", "xmlread.js", "sheets.js", "pdfread.js", "import_docx.js", "import_parts.js", "import_apps.js", "import_sites.js", "importers.js", "import_plan.js", "rowsfit.js", "pack.js", "flow.js", "pictures.js", "docxwrite.js", "fontfile.js", "pdfwrite.js", "export_run.js", "takeout.js", "daysback.js", "transfer.css",
  "offline.mjs", "offline_shelf.js", "phonebar.js",
  "ai_wiki.js", "ai_words.js", "ai_papers.js", "ai_blocks.js", "ai_scan.js", "ai_sources.js", "ai_webcolumn.js", "assistant_panel.mjs", "ai_kit.mjs", "murka.mjs", "ai_text.mjs", "ai_talk.mjs", "ai_voice.mjs", "ai_lists.mjs",
  "ai_mates.mjs", "ai_meeting.mjs", "ai_owner.mjs", "ai_filewords.mjs", "assistant_panel.css", "ai_wiki.css",
  "live.mjs", "textdiff.mjs", "session.mjs", "cotext.mjs", "blocks.css", "tables.css", "wiki.css", "writing.css"];

Promise.all(FILES.map(file => fetch(file, { cache: "no-cache" }).catch(() => null))).then(() => {
  document.head.append(...["wiki.css", "blocks.css", "tables.css", "views.css", "calendar.css", "writing.css", "pages.css", "transfer.css", "ai_wiki.css"]
    .map(href => Object.assign(document.createElement("link"), { rel: "stylesheet", href })));
  // All modules at once instead of level after level of imports.
  document.head.append(...FILES.filter(file => /\.m?js$/.test(file))
    .map(href => Object.assign(document.createElement("link"), { rel: "modulepreload", href })));
  return import("./app.js");
}).catch(partIsLate);

// Called once the settings are here too (app.js): counted off earlier, a page without them would open itself again for ever.
function partsAreHere() {
  try {
    sessionStorage.removeItem("late_tries");
  } catch { /* nothing was kept */ }
}

function partIsLate() {
  // One lost connection is no update of the site: the page tries again at once, twice, and only then says anything.
  let tries = 2;
  try {
    tries = Number(sessionStorage.getItem("late_tries")) || 0;
    sessionStorage.setItem("late_tries", tries + 1);
  } catch { /* no storage: the words come at once */ }
  if (navigator.onLine && tries < 2) {
    setTimeout(() => location.reload(), 1000);
    return;
  }
  // For some minutes after a release the site answers "no such file" for a part of the new files: the page tries again by itself.
  const again = Object.assign(document.createElement("button"), { type: "button", textContent: "Попробовать сейчас" });
  again.addEventListener("click", () => location.reload());
  document.getElementById("app").replaceChildren(
    Object.assign(document.createElement("p"), { textContent: navigator.onLine
      ? "Вики обновляется. Она откроется сама, обычно в течение десяти минут." : "Нет связи. Вики откроется сама, когда связь вернётся." }), again);
  setTimeout(() => location.reload(), 30000);
}
