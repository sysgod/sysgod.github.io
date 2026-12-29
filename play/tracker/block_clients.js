// Block «clients» of the page: tickets with their queues, knowledge bases, clients with their portals, letters (spec TR-07).
// The server's part: Tools/Tracker/core/block_clients.mjs.
import { html } from "tracker/base";
import { attempt, isGuest, state } from "tracker/api";
import { ASK_ACTIONS, ASK_FORMS, askReady, askView, loadAsk, loadMine, mineView, pickedNames } from "tracker/service_ask";
import { CLIENT_ACTIONS, clientChange, clientName, clientsView, clientView, loadClient, loadClients } from "tracker/clients_page";
import { DESK_ACTIONS, DESK_FORMS, deskChange, deskName, deskView, loadDesk, loadTicket, ticketName,
  ticketView } from "tracker/service_desk";
import { articleName, articleView, importPicked, KNOWLEDGE_ACTIONS, KNOWLEDGE_FORMS, knowledgeName, knowledgeView, loadArticle,
  loadKnowledge } from "tracker/kb_page";
import { loadMail, MAIL_ACTIONS, mailPart } from "tracker/mail_page";
import { loadPortal, pickedPortalFiles, PORTAL_ACTIONS, PORTAL_FORMS, portalName, portalReady, portalView } from "tracker/client_portal";
import { RULE_ACTIONS } from "tracker/service_rules";

// The page may be published before the service: a server that does not know the block sends no word about it.
const isNew = () => !!state.start?.has_service;

function pickedFiles(input) {
  const run = input.dataset.kbImport ? importPicked : input.dataset.cliFiles || input.dataset.cliCover ? pickedPortalFiles : null;
  if (!run) {
    return pickedNames(input);
  }
  attempt(() => run(input));
  return true;
}

const outsideOf = (load, view, ready) => ({ load, view, outside: view, ready });

// The menu is read at every drawing, because the first answer of the service comes later than this file.
const menuNow = () => (isNew() ? [{ order: 66, hash: "#/desk", icon: "ticket", title: "Заявки",
  isOn: base => /^#\/(desk|ticket|kb|article|ask|myticket)\b/.test(base) },
{ order: 68, hash: "#/clients", icon: "client", title: "Клиенты", isOn: base => /^#\/clients?\b/.test(base) },
...(isGuest() ? [{ order: 5, hash: "#/portal", icon: "client", title: "Портал", forGuests: true }] : [])] : []);

const block = {
  pages: {
    desk: { title: "Заявки", name: deskName, printed: true, load: loadDesk, view: deskView },
    ticket: { title: "Заявка", name: ticketName, load: loadTicket, view: ticketView },
    ask: { title: "Спросить", forGuests: true, name: extra => extra?.article?.title || extra?.queue?.title || "Спросить",
      ...outsideOf(loadAsk, askView, askReady) },
    myticket: { title: "Моя заявка", forGuests: true, name: extra => extra?.ticket?.number || "Моя заявка",
      ...outsideOf(loadMine, mineView) },
    kb: { title: "База знаний", name: knowledgeName, load: loadKnowledge, view: knowledgeView },
    article: { title: "Статья", name: articleName, printed: true, load: loadArticle, view: articleView },
    clients: { title: "Клиенты", printed: true, load: loadClients, view: clientsView },
    client: { title: "Клиент", name: clientName, printed: true, load: loadClient, view: clientView },
    portal: { title: "Портал клиента", name: portalName, forGuests: true, load: loadPortal, view: portalView, ready: portalReady },
  },
  actions: { ...DESK_ACTIONS, ...RULE_ACTIONS, ...ASK_ACTIONS, ...KNOWLEDGE_ACTIONS, ...CLIENT_ACTIONS, ...PORTAL_ACTIONS,
    ...MAIL_ACTIONS },
  forms: { ...DESK_FORMS, ...ASK_FORMS, ...KNOWLEDGE_FORMS, ...PORTAL_FORMS },
  change: (target, shown) => (target.type === "file" ? pickedFiles(target) : deskChange(target, shown) || clientChange(target, shown)),
  settingsData: async () => (isNew() ? loadMail() : {}),
  settings: [{ order: 70, view: mailPart }],
  cardParts: [{ order: 36, view: ({ tickets = [], clients = [] }) => (tickets.length ||
    clients.length ? html`<section class="panelbox"><h3>Заявки и клиенты</h3>${tickets.map(ticket =>
      html`<p><a href="#/ticket/${ticket.id}">Заявка ${ticket.number}</a></p>`)}
    ${clients.map(client => html`<p><a href="#/client/${client.id}">${client.title}</a> <span class="muted">видит эту запись${client.is_milestone ? " вехой" : ""}</span></p>`)}</section>` : "") }],
  noticeKinds: [["ticket,client", "Заявки и клиенты"]],
  // Words typed into an answer and an open menu are not lost because of news.
  isBusy: () => !!document.querySelector(".svc-page .tb-more[open], .kb-page .tb-more[open]") ||
    [...document.querySelectorAll(".svc-page textarea, .svc-page form[data-form='cli-say'] input, .svc-ask input, .svc-ask textarea")].some(entry => entry.value),
  help: [{ order: 45, view: () => html`<section class="panelbox"><h3>Заявки и клиенты</h3><ul><li><b>Заявка</b>: просьба с номером и сроком. Её берут из очереди, отвечают, а отправитель видит ответ на своей странице.</li>
    <li><b>Служебная заметка</b>: слова только для своих, отправитель их не увидит.</li><li><b>Портал клиента</b>: страница для издателя или заказчика. Там лежит только то, что студия положила сама.</li></ul></section>` }],
};
Object.defineProperty(block, "menu", { get: menuNow });
export default block;
