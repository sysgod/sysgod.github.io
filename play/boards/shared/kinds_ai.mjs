// Block "ai": a step of a chain of the assistant, a helper that stands on the board, and what other things remember of its work. Pure data.
import { MAKES, MODEL_NAMES, STEP_MAKES } from "./helper_words.mjs";
import { identifier, list, matching, oneOf, string, whole } from "./rules.mjs";

export const AI_KINDS = {
  types: {
    aistep: { label: "шаг Мурки", traits: ["editable", "uncolored"],
      defaults: { width: 300, height: 190, text: "", stepMakes: "doc" } },
    mate: { label: "помощник на доске", traits: ["uncolored"], defaults: { width: 220, height: 64, text: "Помощник", emoji: "🤖" } },
  },
  fields: {
    helpedAt: { rule: whole(0, 100000000000000), label: "когда это сделала или правила Мурка" },
    stepMakes: { rule: oneOf(STEP_MAKES), label: "что делает шаг" },
    stepModel: { rule: oneOf(Object.keys(MODEL_NAMES)), label: "какая модель отвечает" },
    stepSeek: { rule: string(200), label: "что искать в документах, трекере и на досках" },
    stepAt: { rule: whole(0, 100000000000000), label: "когда шаг работал" },
    stepOut: { rule: list(600, identifier), label: "что шаг сделал в последний раз" },
    stepWas: { rule: string(60000), label: "что шаг сделал раньше" },
    actWish: { rule: string(2000), label: "о чём кнопка просит Мурку" },
    actMakes: { rule: oneOf(Object.keys(MAKES)), label: "что по кнопке сделает Мурка" },
    mateId: { rule: whole(1, 1000000000), label: "номер помощника" },
    offerText: { rule: string(20000), label: "слова, которые предлагает Мурка" },
    offerWas: { rule: string(20000), label: "слова, которые она предлагает заменить" },
    offerField: { rule: matching(/^[a-zA-Z0-9.]{1,60}$/, "text"), label: "место предложенной правки" },
    soundWords: { rule: string(100000), label: "слова звука: «секунда|текст» по строкам" },
    soundAbout: { rule: string(20000), label: "краткий пересказ и главы" },
  },
};
