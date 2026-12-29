// Block "brand": the style of the studio: colours, letters, signs, ready slides (spec BD-03)
import { applyBrand, brandPanel } from "./brand_panel.mjs";
import { chosenStyle, knownBrand, loadBrand } from "./brand_store.mjs";
import { slideForm } from "./brand_form.mjs";
import { isGuest } from "./api.mjs";
import { openMenu } from "./dom.mjs";

const openPanel = screen => screen.side.open("brand");

// One style: put at once; several: asked which one.
function chooseAndApply(screen, chosen) {
  const { styles } = knownBrand();
  const ids = chosen.map(object => object.id);
  if (styles.length === 1) {
    applyBrand(screen, styles[0], ids);
    return;
  }
  const bar = document.querySelector(".properties [data-action=more]") || screen.canvas || document.body;
  openMenu(bar, styles.map(style => ({ name: `brand_${style.id}`, icon: style.main ? "star" : "brand", label: style.name,
    run: () => applyBrand(screen, style, ids) })));
}

export const brandBlock = {
  name: "brand",
  icons: { brand: "M12 3a9 9 0 1 0 0 18c1.500 0 2-1 1.500-2.200c-.6-1.500.3-2.800 2-2.800H18a3 3 0 0 0 3-3c0-5.500-4-10-9-10z"
    + "M7.500 12h.010M9.500 7.500h.010M14.500 7.500h.010" },
  panels: { brand: { title: "Стиль студии", build: brandPanel } },
  insert: screen => (isGuest() ? [] : [["Студия", [{ name: "brand", label: "Стиль и готовые слайды", run: () => openPanel(screen) }]]]),
  boardMenu: screen => (isGuest() ? [] : [{ name: "brand", icon: "brand", label: "Стиль студии", run: () => openPanel(screen) }]),
  objectMenu: (screen, chosen) => (chosenStyle() && screen.store.canEdit ? [
    { name: "brand_apply", icon: "brand", label: "Применить стиль студии", run: () => chooseAndApply(screen, chosen) },
    chosen.length === 1 && chosen[0].type === "frame" ? { name: "brand_slide", icon: "frame", label: "В готовые слайды",
      run: () => slideForm(screen, chosen[0], knownBrand(), () => loadBrand()) } : null] : []),
  start(screen) {
    loadBrand().catch(error => console.info("brand", error.message));
    let shown = "";
    const selected = () => {
      const now = screen.tools.selected.map(object => object.id).join();
      if (screen.side.kind === "brand" && now !== shown) {
        shown = now;
        screen.side.fill();
      }
    };
    return { selected };
  },
};
