// Historical operation names and generated notifications retain their original
// text in storage. Only apply this to known system text and rift names.
export function riftLabel(text: string) {
  return text.replace(/(?<!\/)\b[Ww]ormhole(s?)\b/g, (word, plural) =>
    (word.startsWith("W") ? "Rift" : "rift") + plural,
  );
}
