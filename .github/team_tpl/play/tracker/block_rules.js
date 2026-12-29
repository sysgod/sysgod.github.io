// Block «rules» of the page: rules, templates, bundles, forms. The server's part: Tools/Tracker/core/block_rules.mjs.
import { html, icon } from "tracker/base";
import { api } from "tracker/api";
import { FORM_ACTIONS, formPage, formReady, formsView, isEmbedded, refreshForm, sendForm } from "tracker/forms";
import { BUNDLE_ACTIONS, bundlesView, bundleTitle, bundleView, loadBundle, loadBundles } from "tracker/bundles_page";
import { bulkRuleButtons, cardLogLink, cardRuleButtons, loadRule, loadRules, projectRuleButtons, projectRulesLink, RULE_ACTIONS, RULE_FORMS, rulePage, rulesView, ruleTitle } from "tracker/rules";
import { changeRole, loadSample, loadTemplates, newByTemplate, sampleTitle, sampleView, TEMPLATE_ACTIONS, TEMPLATE_FORMS, templatesView, watchNewWindow } from "tracker/templates_page";
import { openCard, openCode } from "tracker/card";

const projectOf = ({ route }) => (route?.page === "items" ? route.project : "");

export default {
  pages: {
    rules: { title: "Правила и шаблоны", load: loadRules, view: extra => rulesView(extra) },
    rule: { title: "Правило", name: ruleTitle, load: loadRule, view: extra => rulePage(extra) },
    templates: { title: "Шаблоны", load: loadTemplates, view: extra => templatesView(extra) },
    sample: { title: "Шаблон проекта", name: sampleTitle, load: loadSample, view: extra => sampleView(extra) },
    bundles: { title: "Наборы", load: loadBundles, view: extra => bundlesView(extra) },
    bundle: { title: "Набор", name: bundleTitle, load: loadBundle, view: extra => bundleView(extra) },
    forms: { title: "Формы", load: ({ filter }) => api("forms", filter.project ? { project: filter.project } : {}),
      view: extra => formsView(extra) },
    form: { title: "Форма", load: async ({ id }) => (await api("form_open", { id, ...(isEmbedded() ? { embedded: true } : {}) })).form, view: extra => formPage(extra, true),
      ready: (extra, root) => formReady(extra, root),
      // A form with an open link works for a person without login: only the form, nothing else of the tracker.
      outside: extra => formPage(extra, false) },
  },
  menu: [
    { group: "last", order: 10, hash: "#/forms", icon: "form", title: "Формы" },
    { group: "last", order: 20, hash: "#/rules", icon: "rules", title: "Правила и шаблоны" },
  ],
  projectLinks: [{ order: 10,
    view: project => html`<a class="ghost" href="#/forms?project=${encodeURIComponent(project.key)}">${icon("form", 16)} Формы</a>` }, { order: 11, view: projectRulesLink }],
  topbar: [{ order: 5, view: shown => (projectOf(shown) ? projectRuleButtons(projectOf(shown)) : "") }],
  bulk: [{ order: 5, view: bulkRuleButtons }],
  // Before everything else of the card: a button somebody made is there to be pressed.
  cardParts: [{ order: 1, view: cardRuleButtons }],
  cardButtons: [{ order: 15, view: cardLogLink }],
  newFields: [{ order: 1, view: newByTemplate }],
  cardActions: {
    async "rule-press"({ id }) {
      await RULE_ACTIONS["rule-press"]({ id, codes: openCode() });
      await openCard(openCode(), { quiet: true });
    },
  },
  begin: watchNewWindow,
  actions: { ...RULE_ACTIONS, ...TEMPLATE_ACTIONS, ...BUNDLE_ACTIONS, ...FORM_ACTIONS },
  forms: { "form-send": (form, { extra }) => sendForm(extra, form), ...RULE_FORMS, ...TEMPLATE_FORMS },
  change: target => changeRole(target),
  input({ target }, { extra }) {
    const form = target.closest(".publicform");
    if (form) {
      refreshForm(extra, form);
    }
    return !!form;
  },
};
