// Block "docs": the fields a document and a piece of code get. The types themselves are old (names.mjs).
import { flag, identifier } from "./rules.mjs";

export const DOCS_KINDS = {
  fields: {
    inDoc: { rule: identifier, label: "лежит в документе" },
    noNumbers: { rule: flag, label: "номера строк" },
    // The name of a code block is hidden by "noTitle", the same field a chart has (kinds_extras.mjs).
  },
};
