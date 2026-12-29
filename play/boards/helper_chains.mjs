// Chains of the assistant on the board: a step holds a wish, takes what its lines bring, puts its answer under itself; the next step takes
// that answer. The page leads the run with the rights of the person, so a closed page stops it after the step that is going on.
import { makeKind } from "./shared/helper_formats.mjs";
import { BACK_MS, chainFrom, MAKES, makesInWords, MODEL_NAMES, STEP_MAKES } from "./shared/helper_words.mjs";
import { centerOf } from "./shared/geometry.mjs";
import { createObject, topLayer } from "./shared/objects.mjs";
import { call } from "./api.mjs";
import { element, field, formDialog, iconButton, openMenu, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { askBoard, mayMake, oops, ownChoice, putChanges, setOwnChoice, settled, until } from "./helper_work.mjs";
import { stepPicture } from "./helper_make.mjs";

const VIOLET = "violet";
const isStep = object => object?.type === "aistep";

export class Chains {
  constructor(screen) {
    this.screen = screen;
    this.hidesLines = !!ownChoice().hidesChains;
    screen.view.hidesChain = object => this.hidesLines && this.isOfChain(object);
  }

  get store() {
    return this.screen.store;
  }

  isOfChain(object) {
    const { objects } = this.store;
    return object.type === "connector" && object.color === VIOLET
      && (isStep(objects.get(object.fromId)) || isStep(objects.get(object.toId)));
  }

  turnLines(isHidden) {
    this.hidesLines = isHidden;
    setOwnChoice({ hidesChains: isHidden });
    const { view } = this.screen;
    view.scene.forget();
    view.invalidate();
    toast(isHidden ? "Линии цепочек скрыты только у вас" : "Линии цепочек снова видны");
  }

  // ---------------------------------------------------------------- a new step, its settings

  addStep() {
    const { tools } = this.screen;
    const chosen = tools.selected.filter(object => !["connector", "comment"].includes(object.type));
    this.openForm(null, set => {
      const { objects } = this.store;
      const step = createObject("aistep", { ...set, z: topLayer(objects.values()) + 1 });
      const last = chosen.sort((first, second) => second.x + second.width - first.x - first.width)[0];
      const [x, y] = last ? [last.x + last.width + 80 + step.width / 2, last.y + step.height / 2] : tools.freePoint("aistep", step);
      const [middleX, middleY] = tools.freePoint("aistep", step, [x, y]);
      Object.assign(step, { x: Math.round(middleX - step.width / 2), y: Math.round(middleY - step.height / 2) });
      const lines = chosen.map(source => createObject("connector", { fromId: source.id, toId: step.id, color: VIOLET, z: step.z + 1 }));
      this.store.add([step, ...lines]);
      tools.select([step.id], { isAlone: true });
    });
  }

  openForm(step, save) {
    const choose = (name, options, value) => element("select", { name, "data-step": name },
      options.map(([id, label]) => element("option", { value: id,
      selected: id === value }, label)));
    formDialog(step ? "Шаг Мурки" : "Новый шаг цепочки", [
      field("Что сделать", element("textarea", { name: "text", rows: 4, required: true, maxlength: 4000, autofocus: true,
        placeholder: "Например: собери из этих идей план на неделю" }, step?.text || "")),
      field("Что получится", choose("makes", STEP_MAKES.map(name => [name, MAKES[name]]), step?.stepMakes || "doc")),
      field("Какая модель", choose("model", Object.entries(MODEL_NAMES), step?.stepModel || "auto")),
      field("Что ещё поискать в документах, трекере и на досках",
        element("input", { name: "seek", maxlength: 200, value: step?.stepSeek || "", autocomplete: "off",
        placeholder: "можно не заполнять, например: обучение" })),
      element("p", { class: "muted" },
        "Шаг берёт то, от чего к нему идут линии, и кладёт ответ под собой. Линия от шага к шагу передаёт ответ дальше.")],
    step ? "Готово" : "Поставить", ({ text, makes, model, seek }) =>
      save({ text: text.trim(), stepMakes: makes, stepModel: model, stepSeek: seek.trim() || null }));
  }

  change(step) {
    this.openForm(step, set => this.store.edit([{ id: step.id, set }]));
  }

  // ---------------------------------------------------------------- the run

  // Lines between steps: straight ones and those that go through what a step has made.
  linesBetween() {
    const { objects } = this.store;
    const makerOf = new Map([...objects.values()].filter(isStep).flatMap(step => (step.stepOut || []).map(id => [id, step.id])));
    return [...objects.values()].filter(object => object.type === "connector"
      && isStep(objects.get(object.toId))).map(line => ({ to: line.toId,
      from: isStep(objects.get(line.fromId)) ? line.fromId : makerOf.get(line.fromId) })).filter(line => line.from
        && line.from !== line.to);
  }

  async runFrom(step) {
    const order = chainFrom(step.id, this.linesBetween()).map(id => this.store.objects.get(id)).filter(Boolean);
    for (const [index, { id }] of order.entries()) {
      const next = this.store.objects.get(id);
      if (!next) {
        continue;
      }
      await this.run(next, order.length > 1 ? `Шаг ${index + 1} из ${order.length}` : "Мурка отвечает");
    }
    toast(`Цепочка готова, шагов: ${order.length}`);
  }

  async run(step, words) {
    const { screen } = this;
    if (!step.text?.trim()) {
      throw new Error("В шаге не написано, что сделать");
    }
    const makes = step.stepMakes || "doc";
    const at = centerOf(step);
    if (makes === "picture") {
      const { changes } = await stepPicture(screen, step, at);
      putChanges(screen, changes);
    } else {
      const { answer } = await askBoard(screen, makeKind(makes),
        { step: step.id, wish: step.text, ...(step.stepModel && step.stepModel !== "auto" ? { model: step.stepModel } : {}) },
        { words: `${words}: ${makesInWords(makes)}`, at });
      const { changes } = await call("chain_put", { board: screen.boardId, step: step.id, answer, dry: true });
      putChanges(screen, changes);
    }
    // The next step reads what this one has made, so it must lie on the service first.
    await settled(screen);
    await until(() => !this.store.unsentCount, 20000);
  }

  mayGoBack(step) {
    return !!step.stepWas && step.stepWas !== "[]" && Date.now() + this.store.clockShift - (step.stepAt || 0) < BACK_MS;
  }

  async back(step) {
    await call("chain_back", { board: this.screen.boardId, step: step.id });
    this.store.hurry();
    toast("Прежний ответ вернулся");
  }

  // ---------------------------------------------------------------- a helper of the studio on the board

  async addMate(anchor) {
    const { mates } = await call("ai_mates", {});
    const put = mate => {
      const { tools } = this.screen;
      tools.create("mate", tools.freePoint("mate"), { mateId: mate.id, text: mate.name, emoji: mate.look }, { isTyped: false });
    };
    openMenu(anchor, [...mates.slice(0, 30).map(mate =>
      ({ name: `mate_${mate.id}`, icon: "mate", label: `${mate.look} ${mate.name}`, run: () => put(mate) })),
      { name: "mate_new", icon: "plus", label: "Создать помощника", run: () => this.screen.openHelper({ screen: "mates" }) }]);
  }

  // ---------------------------------------------------------------- what stands in the bar of a chosen step

  buttons(bar, step) {
    const { screen } = this;
    if (!mayMake(screen)) {
      return [];
    }
    const run = work => () => work().catch(oops);
    const hasNext = this.linesBetween().some(line => line.from === step.id);
    return [element("button", { type: "button", class: "primary chainrun", "data-action": "chain-run",
      title: "Мурка ответит и положит ответ под шагом",
      onclick: run(() => this.run(this.store.objects.get(step.id), "Мурка отвечает").then(() => toast("Шаг готов"))) }, icon("play", 16),
        "Пустить"),
    hasNext ? element("button", { type: "button", class: "ghost chainrun", "data-action": "chain-all",
      onclick: run(() => this.runFrom(step)) }, "Вся цепочка") : null,
    iconButton("aigear", "Настроить шаг", () => this.change(step), { "data-action": "chain-set" }),
    this.mayGoBack(step) ? iconButton("undo", "Вернуть прежний ответ шага", run(() => this.back(step)),
      { "data-action": "chain-back" }) : null];
  }
}
