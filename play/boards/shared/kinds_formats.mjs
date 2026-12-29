// Block "formats": its types and fields.
import { FORMAT_STATES } from "./formats.mjs";
import { oneOf } from "./rules.mjs";

export const FORMATS_KINDS = {
  fields: {
    formatState: { rule: oneOf(Object.keys(FORMAT_STATES)), label: "состояние" },
  },
};
