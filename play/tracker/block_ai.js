// Block «ai» of the page: the common assistant in the tracker (SK-02). ai_panel the panel, ai_places its buttons and what waits for a
// decision,
// ai_words words in place and voice, ai_step the step of a rule, ai_desk tickets, ai_call calls. The server's part:
// Tools/Tracker/core/block_ai.mjs.
import { face, html } from "tracker/base";
import { state } from "tracker/api";
import { callButton, callPage, isCalling } from "tracker/ai_call";
import { askHelperPart, DESK_AI_ACTIONS, fillLacks, helperNumbers, lacksPlace, queueHelperPart, ticketHint } from "tracker/ai_desk";
import { isAssistant, listenForAnswers } from "tracker/ai_panel";
import { adviceLine, assistantView, CARD_ACTIONS_OF_AI, cardButtons, fillAsks, forgetScreen, inboxLine, loadAssistant, loadCallable,
  loadWishes,
  matesLike, PLACE_ACTIONS, placeOfHelper, projectBox, thingButton, topButton } from "tracker/ai_places";
import { aboutRule, fillRule, loadSites, ruleByWords, SITE_ACTIONS, SITE_FORMS, sitesPart } from "tracker/ai_step";
import { copySiri, phoneVoice, voiceButton, wordTool } from "tracker/ai_words";

const block = {
  pages: { assistant: { title: "Мурка", load: loadAssistant, view: extra => assistantView(extra) }, call: callPage },
  topbar: [{ order: 90, view: topButton }],
  above: [{ order: 40, view: adviceLine }, { order: 41, view: inboxLine }],
  overview: [{ order: 86, view: projectBox }],
  aboutThing: [{ order: 90, view: thingButton }],
  cardParts: [{ order: 2, view: cardButtons }],
  cardActions: CARD_ACTIONS_OF_AI,
  actions: { ...PLACE_ACTIONS, ...SITE_ACTIONS, ...DESK_AI_ACTIONS, "ai-siri": copySiri },
  forms: SITE_FORMS,
  newFields: [{ order: 2, view: voiceButton }],
  names: [{ order: 10, view: matesLike }],
  wordTools: [{ order: 10, view: wordTool }],
  ruleButtons: [{ order: 10, view: ruleByWords }],
  aboutRule: [{ order: 10, view: aboutRule }],
  askPage: [{ order: 10, view: askHelperPart }],
  queueRules: [{ order: 10, view: queueHelperPart }],
  ticketSide: [{ order: 10, view: ticketHint }],
  basePage: [{ order: 10, view: lacksPlace }],
  deskNumbers: [{ order: 10, view: helperNumbers }],
  meetingButtons: [{ order: 10, view: ({ meeting }) => callButton("meeting", meeting.id) }],
  settingsData: loadSites,
  settings: [{ order: 60, view: sitesPart }, { order: 16, view: phoneVoice }],
  noticeKinds: [["helper", "Мурка"]],
  noticePlace: item => placeOfHelper(item),
  cardDrawn: layer => fillAsks(layer),
  drawn(root) {
    forgetScreen();
    fillRule(root);
    fillLacks(root);
  },
  isBusy: () => isCalling() && !!document.querySelector(".ai-call:not(.is-folded) :focus")
    || !!document.querySelector(".ai-decision textarea:focus, [data-ai-lines] > *"),
  begin() {
    if (isAssistant()) {
      loadWishes().catch(() => {});
      loadCallable().catch(() => {});
      listenForAnswers();
    }
  },
  help: [{ order: 60, view: () => html`<section
    class="panelbox"><h3>Мурка</h3><ul><li><b>${face()}</b> открывает разговор о том, что сейчас на экране. Она видит только то, что видишь
    ты.</li>
    <li>Изменения она <b>предлагает</b>: отметь нужные и нажми «Сделать». «Отменить всё» вернёт, как было.</li><li>В правилах она сначала
    показывает, что подготовила. Это ждёт на странице «Мурка».</li></ul></section>` }],
};
// The menu is read at every drawing: whether the assistant is open to this person comes with the first answer of the service.
Object.defineProperty(block, "menu", { get: () => (isAssistant() ? [{ order: 25, hash: "#/assistant", icon: "murka", title: state.start.assistant.name,
  count: () => state.start.assistant.waits, isOn: base => base.startsWith("#/assistant") }] : []) });
export default block;
