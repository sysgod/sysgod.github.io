// Block "depend": a line between two things that says what one means for the other.
import { flag, oneOf } from "./rules.mjs";

export const DEPEND = {
  blocks: { label: "Мешает начать", verb: "мешает", back: "ждёт", color: "orange" },
  causes: { label: "Ведёт к", verb: "ведёт к", back: "следует из", color: "violet" },
  relates: { label: "Связано с", verb: "связано с", back: "связано с", color: "teal" },
  duplicates: { label: "Повторяет", verb: "повторяет", back: "повторено в", color: "gray" },
};

export const DEPEND_KINDS = {
  fields: {
    depend: { rule: oneOf(Object.keys(DEPEND)), label: "зависимость" },
    draft: { rule: flag, label: "черновик" },
  },
};
