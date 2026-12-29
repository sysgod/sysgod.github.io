// Block "apps": the card of an app. The app keeps its fields fresh by its own number of the thing (`appRef`).
import { list, string } from "./rules.mjs";

const appId = value => (/^[a-z][a-z0-9-]{2,39}$/.test(value) ? value : undefined);

export const APPS_KINDS = {
  types: { appcard: { label: "карточка приложения", defaults: { width: 300, height: 170, text: "Карточка" }, traits: ["opened"] } },
  fields: {
    app: { rule: appId, label: "приложение, чья это карточка" },
    appRef: { rule: string(200), label: "номер вещи в самом приложении" },
    appState: { rule: string(40), label: "состояние на карточке" },
    appAbout: { rule: string(400), label: "пара слов под названием" },
    appFields: { rule: list(12, string(160)), label: "поля карточки: «Название|значение»" },
  },
};
