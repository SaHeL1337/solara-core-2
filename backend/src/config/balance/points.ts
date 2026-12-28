import { rules } from "./index";
export const { resourcesPerPoint, fluxValue } = rules;
export function cost(c: { titanium: number; silicate: number; isotope: number; flux?: number }) {
  return c.titanium + c.silicate + c.isotope + (c.flux ?? 0) * fluxValue;
}
