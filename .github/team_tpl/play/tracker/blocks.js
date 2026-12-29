// The blocks of the page, one line per block (Tools/Tracker/AGENTS.md «Как добавить блок»). What a block may give, all of it by wish:
//   pages        {name: {title, name(extra), printed, load(route), items(extra), view(extra, route), ready(extra, root), outside(extra)}}; address #/name
//   tabs         {name: {title, order, onlyProject, isWhole, load(route), view(items, options, extra)}}: views of a project; icon = the name
//                more(route) -> Promise of an object: what the view needs besides the records, comes in `extra` with the project
//   menu         [{group: "" | "plans" | "last", order, hash, icon, title, count(), isHot}]
//   actions, forms, cardActions, cardForms   {name(dataset or form, shown)} for data-act, data-form, data-card, data-cardform
//   overview, aboutProject, projectLinks, settings, topbar, bulk, filters, marks, help   [{order, view(what is shown)}]
//   cardFields, cardMore, cardParts, cardButtons   [{order, view(item or card)}]
//   newFields    [{order, view(values typed so far, own fields)}]: lines of the window of a new record
//   settingsData(), overviewData(key)   -> Promise of an object: what «Настройки» and «Обзор» load for the block
//   noticeKinds  [[kinds with commas, title]]: chips of «Входящие»
//   columns      {name: {title, value(item), text(item)}} of the table;   filterNames [names]: filters that go to the server as they are
//   fieldLabels  {name: words} for the history of a card;   keys {code of a key: action(shown)}
//   click, change, input, keydown (event or target, shown), cardClick, cardChange (target) -> true when it was theirs
//   cardDrawn(layer) after every drawing of the card;   forGuests on a page and a menu line, notForGuests on a tab: what a guest sees
//   aboutThing [{order, view(kind, thing)}] in the line of a goal and a portfolio;   failed [{order, view(route, error)}] on the screen «Не открылось»
//   triageButtons [{order, view(item)}] in «Разобрать»;   portfolioData(id) -> Promise of an object, inPortfolio [{order, view(what is loaded)}]: a portfolio
//   hidesTab(name, route) -> true: this view is not offered;   noticePlace(item) -> address a notice `S-...` leads to
//   sideHead, sideTop, above  [{order, view(...)}]: the head of the menu, lines on top of it (view gets the maker of a link), a line over every page
//   keepFile(box) -> a function (file) => number of the kept file, when the text field `box` is a place of the block (word_box.js)
//   dropped(finished, shown) -> true: a dragged record landed on a place of the block;   keyWords {key: words} for the window of keys
//   windowDrawn(window)       a window that asks was drawn;   assigned(person, code): somebody got a record in its card
//   projectWays  [{name, title, isOn(), run(values)}]: one more way to begin a new project;   a tab with `isHidden` opens only by its address
//   wordTools, ruleButtons, aboutRule, askPage, queueRules, ticketSide, basePage, deskNumbers, meetingButtons   [{order, view(extra)}]: one more part of
//   those places;   names [{order, view(words)}] -> [{sign, title, hint, text}]: who else may be called after «@»
//   isBusy() -> true: news must wait;   begin(onNews) after signing in;   drawn(root, isFirst) after every drawing
import { connect } from "tracker/hooks";
import work from "tracker/block_work";
import access from "tracker/block_access";
import fields from "tracker/block_fields";
import dates from "tracker/block_dates";
import rules from "tracker/block_rules";
import capacity from "tracker/block_capacity";
import reports from "tracker/block_reports";
import clients from "tracker/block_clients";
import develop from "tracker/block_develop";
import links from "tracker/block_links";
import device from "tracker/block_app";
import assistant from "tracker/block_ai";

connect([
  work,
  access,
  fields,
  dates,
  rules,
  capacity,
  reports,
  clients,
  develop,
  links,
  device,
  assistant,
]);
