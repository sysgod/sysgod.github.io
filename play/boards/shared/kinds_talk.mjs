// Block "talk" (spec BD-03 §19): what a comment, a word to a person and a told walk add to an object. No types of its own.
import { flag, key, list, matching, oneOf, string, whole } from "./rules.mjs";

export const TALK = { pictures: 4, labels: 20, people: 20, voiceSeconds: 180, cuts: 20, pictureBytes: 1024 * 1024 };
export const STORY_KINDS = { voice: "голос", camera: "камера", screen: "экран" };
const PERSON_KEY = matching(/^(group:)?[\p{L}\d_.-]{1,60}$/u, "alyona");
const FILE_ID = matching(/^[0-9a-f]{16,64}$/, "номер файла");

// [[from, to], …] in tenths of a second, in order, without overlaps: what is left out when a story is played.
export function cleanCuts(value) {
  const pairs = list(TALK.cuts, list(2, whole(0, 36000)))(value).filter(([from, to]) => to > from)
    .sort((first, second) => first[0] - second[0]);
  const joined = [];
  for (const [from, to] of pairs) {
    const last = joined.at(-1);
    if (last && from <= last[1]) {
      last[1] = Math.max(last[1], to);
    } else {
      joined.push([from, to]);
    }
  }
  return joined;
}

export const TALK_KINDS = {
  fields: {
    mentions: { rule: value => [...new Set(list(TALK.people, PERSON_KEY)(value))], label: "кого позвали" },
    pictures: { rule: list(TALK.pictures, FILE_ID), label: "картинки" },
    voice: { rule: FILE_ID, label: "голос" },
    voiceSeconds: { rule: whole(1, TALK.voiceSeconds), label: "голос" },
    label: { rule: key, label: "метка" },
    pinned: { rule: flag, label: "закрепление" },
    editedAt: { rule: whole(0, 100000000000000), label: "правка" },
    cuts: { rule: cleanCuts, label: "вырезанное" },
    story: { rule: oneOf(Object.keys(STORY_KINDS)), label: "рассказ" },
    storyNote: { rule: string(300), label: "о чём рассказ" },
  },
};
