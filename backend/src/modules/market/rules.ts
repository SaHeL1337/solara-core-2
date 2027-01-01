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
  if (!inRange(t.give, t.giveAmount, t.want, t.wantAmount))
    throw new Error("Price outside the allowed range.");
}

function inRange(give: Good, amount: number, want: Good, price: number) {
  const a = BigInt(amount) * BigInt(weights[give]),
    b = BigInt(price) * BigInt(weights[want]);
  return a > 0n && b > 0n && a <= 2n * b && b <= 2n * a;
}

export type Purchase = { receive: number; pay: number; remaining: number };
type Listing = {
  give: string;
  want: string;
  giveAmount: number;
  wantAmount: number;
  initialGive?: number | null;
  initialWant?: number | null;
};

// One quote ladder for the browser, pilots and execution. Keep at most 100
// stops, in round increments. Price the cumulative amount at the original rate
// so splitting an odd lot repeatedly never accumulates a rounding error.
export function portions(f: Listing) {
  if (!isGood(f.give) || !isGood(f.want)) return [];
  const original = f.initialGive ?? f.giveAmount,
    price = f.initialWant ?? f.wantAmount;
  const byPayment = f.want === "flux";
  const size = byPayment ? price : original;
  const remaining = byPayment ? f.wantAmount : f.giveAmount;
  const power = 10 ** Math.max(0, Math.floor(Math.log10(size / 100)));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n * 100 >= size) ?? size;
  const quotes: Purchase[] = [];
  const proportional = (n: number, other: number) =>
    Number((BigInt(n) * BigInt(other) + BigInt(Math.floor(size / 2))) / BigInt(size));
  for (let n = step; n < remaining; n += step) {
    const cumulative = size - remaining + n;
    const receive = byPayment ? proportional(cumulative, original) - (original - f.giveAmount) : n;
    const pay = byPayment ? n : proportional(cumulative, price) - (price - f.wantAmount);
    const left = f.giveAmount - receive,
      due = f.wantAmount - pay;
    // Neither a tiny fill nor a leftover may evade the market price guard.
    if (!inRange(f.give, receive, f.want, pay) || !inRange(f.give, left, f.want, due)) continue;
    if (Math.abs(pay * original - receive * price) > 0.05 * Math.min(receive * price, left * price))
      continue;
    quotes.push({ receive, pay, remaining: f.giveAmount });
  }
  quotes.push({ receive: f.giveAmount, pay: f.wantAmount, remaining: f.giveAmount });
  return quotes;
}
