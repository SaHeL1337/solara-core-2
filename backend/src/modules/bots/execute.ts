import { balance } from "../freight/balance";
import { randomUUID } from "node:crypto";
import type { CommandTx } from "../../lib/command";
import { order } from "../empire/orders";
import { manage } from "../empire/manage";
import { launch } from "../empire/operations";
import { buyLicense } from "../empire/licenses";
import { fleetService } from "../fleet/fleet.service";
import { conquestService } from "../conquest/conquest.service";
import { TechtreeService } from "../techtree/techtree.service";
import { withdraw } from "../rifts/events";
import { send } from "../freight/freight";
import { exchangeFlux } from "../trading/trading.service";
import { acceptOffer, cancelOffer, postOffer } from "../market/market";
import type { Intent } from "./rules";

// The pilot cannot specify an account, price override, time, or success result.
export async function execute(tx: CommandTx, id: string, planetId: string, a: Intent) {
  switch (a.kind) {
    case "upgrade":
    case "ship": {
      const { item } = await order(id, [planetId], a, false, undefined, tx);
      if (
        !item ||
        (a.kind === "upgrade" && (!("targetLevel" in item) || item.targetLevel !== a.level))
      )
        throw Error("Queue changed");
      return item.id;
    }
    case "assign":
    case "automation":
      await manage(id, [planetId], { ...a, build: true }, tx);
      return;
    case "license":
      await buyLicense(id, a.expected, tx);
      return;
    case "exchange":
      await exchangeFlux(id, [{ planetId, fluxAmount: a.amount }], tx);
      return;
    case "research":
      return (await TechtreeService.startResearch(id, a.type, tx)).id;
    case "balance":
      await balance(id, { ids: a.ids, group: null, role: "both" }, false, tx);
      return;
    case "send":
      return (
        await send(
          id,
          { from: planetId, to: a.target, requestId: randomUUID(), cargo: a.cargo },
          tx,
        )
      ).id;
    case "list":
      return (await postOffer(id, { planetId, requestId: randomUUID(), ...a.terms }, false, tx)).id;
    case "cancel":
      return (await cancelOffer(id, a.offer, tx)).id;
    case "accept":
      return (
        await acceptOffer(
          id,
          { planetId, id: a.offer, seconds: a.seconds, purchase: a.purchase },
          tx,
        )
      ).id;
    case "withdraw":
      await conquestService.withdraw(id, a.target, a.siege, tx);
      return;
    case "recall":
      if (!(await withdraw(a.target, id, tx))) throw Error("Rift changed");
      return;
    case "fleet": {
      if (a.waves && a.owner && a.mission === "ATTACK") {
        await launch(
          id,
          {
            targetId: a.target,
            expectedSiege: a.siege,
            owner: a.owner,
            mission: a.mission,
            waves: a.waves.map((wave) => ({ ...wave, expectedNight: a.expectedNight })),
            sync: !!a.sync,
          },
          tx,
        );
        return;
      }
      if (a.owner) {
        const [current] = await tx.$queryRaw<
          { ownerId: string }[]
        >`SELECT "ownerId" FROM "Planet" WHERE id=${a.target} FOR SHARE`;
        if (current?.ownerId !== a.owner) throw Error("Ownership changed");
      }
      return (
        await fleetService.dispatchFleet(
          id,
          planetId,
          a.target,
          a.mission,
          a.ships,
          a.mode,
          a.siege,
          tx,
          a.expectedOutpost,
          a.expeditionMode,
          undefined,
          undefined,
          a.riftLossLimit,
          a.expectedNight,
        )
      ).id;
    }
    default:
      throw Error("Unavailable activity");
  }
}
