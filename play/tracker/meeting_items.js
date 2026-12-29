// Names one record: by its number or by words. One window for every place that asks «which record».
import { api } from "tracker/api";
import { ask } from "tracker/dialogs";

export async function itemOption(title) {
  const values = await ask({ title, button: "Дальше", fields: [{ name: "wanted", title: "Номер или слова", required: true, hint: "T-12 или «вход»" }] });
  if (!values) {
    return "";
  }
  const wanted = values.wanted.trim();
  if (/^[a-z]-\d+$/i.test(wanted)) {
    return wanted.toUpperCase();
  }
  const { items } = await api("list", { text: wanted, limit: 20 });
  if (!items.length) {
    throw new Error("Такой записи не нашлось");
  }
  const chosen = await ask({ title, button: "Взять", fields: [{ name: "code", title: "Запись", options: items.map(item => [item.code, `${item.code} ${item.title}`]) }] });
  return chosen?.code || "";
}
