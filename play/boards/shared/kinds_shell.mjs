// Block "shell": how hard the pen pressed at every point of a stroke, in percent. One number per point of `points`.
const MOST_POINTS = 3000;
const isPercent = value => Number.isInteger(value) && value >= 0 && value <= 100;

export const SHELL_KINDS = {
  fields: {
    pressure: {
      rule: value => {
        if (!Array.isArray(value) || value.length > MOST_POINTS || !value.every(isPercent)) {
          throw new Error(`нужен список чисел от 0 до 100, не больше ${MOST_POINTS}`);
        }
        return value;
      },
      label: "нажим пера",
    },
  },
};
