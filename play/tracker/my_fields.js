// Own fields of a person in «Мои»: kept beside the page, because the list and the card show them and nobody else gets them.
import { api, isGuest } from "tracker/api";

let mine = { fields: [], values: {} };

export const myFields = () => mine.fields;
export const myValues = code => mine.values[code] || {};

export async function loadMine() {
  mine = isGuest() ? mine : await api("thing_fields", { kind: "my" }).catch(() => mine);
  return mine;
}

export async function saveMine(id, code, value) {
  await api("thing_value_set", { kind: "my", id, subject: code, value: { value } });
  return loadMine();
}
