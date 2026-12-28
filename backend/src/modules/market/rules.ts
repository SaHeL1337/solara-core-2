import { current, trading, mines } from "../../config/balance";
import { materials } from "../mining/rules";

export const goods = [...materials, "flux"] as const;
export type Good = (typeof goods)[number];
export type Terms = {
  give: Good;
  giveAmount: number;
  want: Good;
  wantAmount: number;
  maxSeconds: number;
};
export const isGood = (key: string): key is Good => goods.some((k) => k === key);
const rates = mines.map((m) => current.values["output." + m]);
const common = rates.reduce((a, b) => a * b, 1);
const [titanium, silicate, isotope] = rates.map((n) => common / n);
const cost = trading.fluxBaseRatio;
export const weights = {
  titanium,
  silicate,
  isotope,
  flux: titanium * cost.titanium + silicate * cost.silicate + isotope * cost.isotope,
};
export const maxDeliverySeconds = 86400;
export const maxAmount = 100_000_000;
export const maxOffers = 20;
export function validateTerms(t: Terms) {
  if (!isGood(t.give) || !isGood(t.want) || t.give === t.want)
    throw new Error("Choose two different goods.");
  if (
    ![t.giveAmount, t.wantAmount].every((n) => Number.isSafeInteger(n) && n >= 1 && n <= maxAmount)
  )
    throw new Error("Enter positive whole amounts.");
  if (!Number.isInteger(t.maxSeconds) || t.maxSeconds < 60 || t.maxSeconds > maxDeliverySeconds)
    throw new Error("Choose a delivery limit from 1 minute to 24 hours.");
  const a = BigInt(t.giveAmount) * BigInt(weights[t.give]),
    b = BigInt(t.wantAmount) * BigInt(weights[t.want]);
  if (a > 2n * b || b > 2n * a) throw new Error("Price outside the allowed range.");
}
