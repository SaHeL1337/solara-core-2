import { marketState, postOffer, cancelOffer, acceptOffer } from "../market/market";
import { Router, type Request } from "express";
import { balance, pause } from "./balance";
import { freightState, recall, send } from "./freight";

const router = Router();
function route(
  method: "get" | "post",
  path: string,
  fn: (userId: string, r: Request) => Promise<unknown>,
) {
  router[method](path, async (req, res) => {
    try {
      res.json(await fn((req as any).auth.userId, req));
    } catch (error) {
      if (error instanceof Error && !("code" in error) && !(error instanceof TypeError)) {
        res.status(400).json({ error: error.message });
      } else {
        console.error("Freight request failed", error);
        res.status(409).json({ error: "Freight unavailable. Refresh and retry." });
      }
    }
  });
}
route("get", "/", (user, r) =>
  freightState(user, String(r.query.from ?? ""), String(r.query.to ?? "")),
);
route("post", "/send", (user, r) => send(user, r.body ?? {}));
route("post", "/recall", (user, r) => recall(user, String(r.body?.id ?? "")));
route("post", "/policy", (user, r) => balance(user, r.body ?? {}, r.body?.preview === true));
route("post", "/pause", (user, r) => pause(user, r.body?.paused));
route("get", "/market", (user, r) => marketState(user, String(r.query.planetId ?? "")));
route("post", "/market/post", (user, r) => postOffer(user, r.body ?? {}));
route("post", "/market/cancel", (user, r) => cancelOffer(user, r.body?.id));
route("post", "/market/accept", (user, r) => acceptOffer(user, r.body ?? {}));
export default router;
