// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// The sign of a page (front matter "icon:") and its cover. Shared with the page, so no imports.
//   🎮            an emoji                       :gusya:                 an emoji of the studio (own_emoji.mjs)
//   svg:rocket/red a drawn sign in a colour       images/logo_1a2b.png    a picture that lies beside the page
//   cover: red (a colour), mix:sunset (two colours that flow into each other) or a path of a picture; cover_y: 30 (which part is seen, %)
export const SIGN_COLOURS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
export const MIXES = { sunset: "Закат", sea: "Море", forest: "Лес", berry: "Ягода", dawn: "Рассвет", night: "Ночь", peach: "Персик",
  mint: "Мята" };
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\p{Regional_Indicator}|\u200d|\ufe0f)+$/u;
export const OWN_SIGN = /^:([\p{L}][\p{L}\d_-]{1,31}):$/u;
const DRAWN = /^svg:([a-z\d-]{1,30})(?:\/([a-z]+))?$/;
const PICTURE = /^(?!.*:)[^\s<>"|?*\\][^<>"|?*\\]*\.(png|jpe?g|webp|gif|svg)$/i;

export const isPicturePath = value => PICTURE.test(value);
export const isEmoji = value => EMOJI.test(value);
export function isSign(value) {
  const drawn = String(value).match(DRAWN);
  return drawn ? !drawn[2] || SIGN_COLOURS.includes(drawn[2]) : OWN_SIGN.test(value) || EMOJI.test(value);
}
// -> { kind: "emoji" | "own" | "drawn" | "picture" | "words", ... }
export function readSign(value) {
  const text = String(value || "").trim();
  const drawn = text.match(DRAWN);
  if (drawn) {
    return { kind: "drawn", name: drawn[1], colour: drawn[2] || "" };
  }
  const own = text.match(OWN_SIGN);
  if (own) {
    return { kind: "own", name: own[1].toLowerCase() };
  }
  return isPicturePath(text) ? { kind: "picture", path: text } : { kind: "emoji", text };
}
// Where only words fit (a title of a browser tab, a list of a <select>): a drawn sign and a picture are left out.
export const signWords = value => (readSign(value).kind === "emoji" ? readSign(value).text : "");
