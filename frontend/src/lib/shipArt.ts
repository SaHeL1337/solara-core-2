export function shipArt(type: string) {
  return type === "EXCAVATOR" ? "/ships/excavator.svg" : "/ships/" + type.toLowerCase() + ".webp";
}
