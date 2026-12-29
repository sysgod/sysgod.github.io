// Block "extras": how its types are drawn.
import { describeDates, drawDates, layoutDates } from "./widget_dates.mjs";
import { describeGrid, drawGrid, layoutGrid } from "./widget_grid.mjs";
import { WIRE_FORMS } from "./wire_forms.mjs";
import { describePeople, drawPeople, layoutPeople } from "./widget_people.mjs";

// The size of a grid follows what lies in it, so its picture is counted anew whenever something on the board changed.
const wholeBoard = (_, objects) => objects?.revision;

// A name does not always fit a card: the pointer tells the whole card.
function tipOfPerson(object, x, y) {
  const { spots, fields } = layoutPeople(object);
  const spot = spots.find(entry => entry.person && x >= entry.x && x <= entry.x + entry.width && y >= entry.y && y <= entry.y
    + entry.height);
  return spot ? [spot.person.text, ...fields.map(field => spot.person[field.name])].filter(Boolean).join(" · ") : "";
}

export const EXTRAS_LOOKS = {
  shapes: WIRE_FORMS,
  types: {
    grid: { layout: layoutGrid, draw: (object, context, layout) => drawGrid(object, context, layout), describe: describeGrid,
      depends: wholeBoard, isFreeSize: true },
    dates: { layout: layoutDates, draw: drawDates, describe: describeDates, isFreeSize: true },
    people: { layout: layoutPeople, draw: drawPeople, describe: describePeople, tip: tipOfPerson },
  },
};
