// What the blocks of the page give (the page's twin of Tools/Tracker/core/hooks.mjs). Common files ask here and never name a block.
const connected = [];

export const connect = blocks => connected.push(...blocks);

// The parts of one place from the common file and from all blocks, by `order`.
export const partsOf = (place, own = []) => [...own, ...connected.flatMap(block => block[place] || [])]
  .sort((first, second) => (first.order || 0) - (second.order || 0));

// Named things of all blocks in one object: pages, tabs, actions, forms, columns.
export const gathered = place => Object.assign({}, ...connected.map(block => block[place]));

// Everybody is told; the answer says whether somebody took it.
export const told = (place, ...given) => connected.map(block => block[place]?.(...given)).some(Boolean);

// The first answer to a question only one block knows, or undefined.
export const firstOf = (place, ...given) => connected.map(block => block[place]?.(...given)).find(Boolean);

// Answers of all blocks to one question in one object: what «Настройки» or «Обзор» must load.
export const asked = async (place, ...given) => Object.assign({}, ...await Promise.all(connected.map(block => block[place]?.(...given))));

export const changed = () => window.dispatchEvent(new CustomEvent("tracker:changed"));
export const redraw = () => window.dispatchEvent(new CustomEvent("tracker:render"));
