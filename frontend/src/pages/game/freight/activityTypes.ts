import type { Overflow } from "@/components/game/StorageWarning";
import type { Cargo } from "./Policy";

export type Good = keyof Cargo | "flux";
export type Receipt = {
  id: string;
  phase: string;
  partner: string | null;
  other: string | null;
  reason: string | null;
  send: Good;
  sendAmount: number;
  overflow?: Overflow;
  lostAmount?: number;
  listedAmount?: number | null;
  receive: Good;
  receiveAmount: number;
  acceptedAt: string | null;
  arrivesAt: string | null;
  back: string | null;
  maxSeconds: number;
};
export type Trip = {
  overflow?: Overflow;
  id: string;
  originId: string;
  origin: string;
  destination: string;
  phase: string;
  reason: string | null;
  automatic: boolean;
  cargo: Cargo;
  delivered: Cargo | null;
  returned?: Cargo | null;
  dueAt: string;
  returnsAt: string;
  launchedAt: string;
};
export type HubCapacity = {
  level: number;
  limit: number;
  free: number;
  marketCargo: number;
  firstReturn: string | null;
};
export type Entry = { due: string | null } & (
  { kind: "shipment"; trip: Trip } | { kind: "market"; trade: Receipt }
);
export type TradingActivity = HubCapacity & {
  now: string;
  receivedAt?: number;
  total: number;
  entries: Entry[];
};
