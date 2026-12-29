// Block "look": what the look and the accessibility add to an object. No types of its own, one field.
import { string } from "./rules.mjs";

export const LOOK_KINDS = {
  fields: {
    alt: { rule: string(1000), label: "описание для чтения с экрана" },
  },
};
