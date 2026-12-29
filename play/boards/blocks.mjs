// How a block of functions joins the page (Tools/Boards/AGENTS.md, "Новый блок"). A leaf: the common modules import it and ask the blocks
// what they bring; the list of the blocks lies in block_list.mjs, which only main.mjs imports, so a block may import anything.
//
// A block is an object, every part of it may be left out:
//   icons: { name: "svg path" }
//   tools: { name: { label: "Штамп (Y)", key: "KeyY", place: "bar" | "phone" | "insert", options: {}, words: "подсказка",
//            begin(tools, start), options panel: build(screen) } }          place "phone" = in the bar of a computer and of a phone
//   keys: [{ code: "KeyI", ctrl, shift, alt, keys: "Alt + I", meaning: "что делает", run(screen, event), isOn(screen) }]   in help too
//   insert(screen, button), boardMenu(screen), objectMenu(screen, chosen), placeMenu(screen, world), exports(screen, chosen),
//   properties(bar, chosen), top(screen), listTop(list), listMenu(list, board), listTools(list)      lists of menu entries or nodes
//   panels: { kind: { title, build(side), follows: true } }        side panel; follows = filled again when the board changes
//   widgets: { type: { tap, type, begin, cursor, tip, key, paste, pluses, size, buttons, starter, take } }     hands inside of a widget:
//        tap(tools, object, world), type(...) a press and a double press -> true when done; begin(tools, object, start) -> action or null;
//        cursor(tools, object, world), tip(object, world, objects), key(tools, event, object) -> function, paste(tools, event, object)
//        -> true, pluses(tools, object) -> list, size(object, set, more) -> set, buttons(bar, object) -> nodes, starter(today) -> { set,
//        typeAt }, take(tools, object, things, world) -> true when the things dragged over it went into it, edit(tools, object) -> true
//        when it opened its own editor: tools.editing = { id, area, part: { place(), close() } }
//        step(object, spot, { isTab, isBack, isNew }) -> what is written next (as stepAfterTyping), removal(object, spot) -> set that takes
//        the part away, trash(bar, object) -> the button of the bin for the chosen part
//   handles(tools, object) -> [{ x, y, isRound, cursor, begin }]     more handles of one chosen thing, in pixels of the screen
//   tip(object) -> words                what is told when the pointer rests on a thing
//   takeScheme(screen, text)            true when the block has drawn a scheme out of these words itself
//   settings({ screen, refresh })       nodes of the window "Профиль и настройки"
//   listFace(list, board) -> [node]     another picture of a board in the list
//   takeFile(screen, file, place), takeBoardFile(list, file)        true when the block takes this file: on a board, in the list of boards
//   takePaste(tools, clipboardData)     true when the block takes what another program has put into the clipboard
//   deckChoices(screen, file, place) -> [{ name, title, about, run }]     what else a PDF or a PowerPoint may become
//   openLink(screen, object)            true when the block opened the object itself
//   showThing(screen, object)           true when the block showed something that has no place on the board (a row of data)
//   pressThing(screen, object)          true when one press on this thing does something (a button of a meeting); it is chosen as well
//   meetingMenu(screen) -> [[title, [{ name, sign, label, isOn, run }]]]     tiles of the menu «Встреча» (meeting_hub.mjs)
//   routes: [{ pattern, open(match, page) }]                        addresses after #; page = { root, showState, openScreen, toList }
//   focus: { type: { build(host) } }    a type that opens on the whole screen, see focus.mjs; focusMenu(host) = more entries of its menu
//   start(screen) -> { close(), place(), selected() }               once for an open board; place runs after a frame
//   problem({ status, message }, page)  true when the block showed its own words for a page that did not open
//   listMarks(list, board), listCard(list, board, card)   small signs beside a name; a hand on the whole card
//   emptyBoard(screen) -> [node]        under the words of an empty board
//   showParts(screen) -> [{ node, frame(frame, { go, index, count }) }]     a button in the bar of the show; frame(…) runs at
//                                       every frame that is shown, go(1) goes on
//   startPage(page)                     once, when the page starts
//   helpEntries({ screen, close }) -> [node]      more buttons of the corner of help
//   signInWays() -> [node]              more buttons for whoever has no sign-in yet
//   threadParts(screen, thread, replies), messageParts(screen, message), storyParts(screen, { id, sound, bar }), filmParts(screen, object,
//   player), catchParts(screen, days), spaceParts({ space }), shelfParts(close), docParts(editor) -> [node]      more under a talk, a message, in the bar of a
//                                       story, of a video, of «без меня», in the head of a space, over the shelf
import { addIcons } from "./icons.mjs";
import { TOOL_LABEL } from "./tool_names.mjs";

const blocks = [];

export function useBlocks(list) {
  for (const block of list) {
    blocks.push(block);
    addIcons(block.icons || {});
    for (const [name, { label }] of Object.entries(block.tools || {})) {
      if (TOOL_LABEL[name]) {
        throw new Error(`the block "${block.name}" brings the tool "${name}" that is there already`);
      }
      TOOL_LABEL[name] = label;
    }
  }
}

// What all blocks bring under this name, one after another.
export function collect(name, ...given) {
  return blocks.flatMap(block => {
    const part = block[name];
    return (typeof part === "function" ? part.call(block, ...given) : part) || [];
  }).filter(Boolean);
}

// The first block that says yes.
export const isTaken = (name, ...given) => blocks.some(block => block[name]?.(...given));

const named = (name, wanted) => blocks.find(block => block[name] && Object.hasOwn(block[name], wanted))?.[name][wanted] || null;
export const blockTool = name => named("tools", name);
export const blockPanel = kind => named("panels", kind);
export const blockWidget = type => named("widgets", type);
export const blockFocus = type => named("focus", type);

// Tools of the blocks that stand in this place, as names.
export function toolsIn(...places) {
  return blocks.flatMap(block => Object.entries(block.tools || {}))
    .filter(([, tool]) => places.includes(tool.place || "insert")).map(([name]) => name);
}

export function toolByKey(code) {
  return blocks.flatMap(block => Object.entries(block.tools || {})).find(([, tool]) => tool.key === code)?.[0];
}

export function keyOfBlock(event, screen) {
  const { code, shiftKey, altKey } = event;
  const isControl = event.ctrlKey || event.metaKey;
  return blocks.flatMap(block => block.keys || []).find(entry => entry.code === code && !!entry.ctrl === isControl
    && !!entry.shift === shiftKey
    && !!entry.alt === altKey && (!entry.isOn || entry.isOn(screen)));
}

// Entries [title, tiles] of the blocks join the groups with the same title.
export function joinGroups(groups, more) {
  const joined = groups.map(([title, tiles]) => [title, [...tiles]]);
  for (const [title, tiles] of more) {
    const group = joined.find(([known]) => known === title);
    if (group) {
      group[1].push(...tiles.filter(Boolean));
    } else {
      joined.push([title, tiles.filter(Boolean)]);
    }
  }
  return joined;
}
