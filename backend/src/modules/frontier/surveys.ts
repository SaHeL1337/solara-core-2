import type { CommandTx } from "../../lib/command";
import { minute } from "../mining/rules";

const limit = 2;
const analysisMs = 15 * minute;

// In flight, only a still-undiscovered signal occupies a slot. A successful
// survey records its operation time on the flight, which outlives the site.
// Black-hole flights use a separate clock and never occupy a survey slot.
export async function surveyStatus(tx: CommandTx, userId: string, now = Date.now()) {
  const flights = await tx.fleetMovement.findMany({
    where: {
      userId,
      missionType: "EXPLORE",
      expeditionSeconds: 0,
      OR: [
        { status: { in: ["EN_ROUTE", "OPERATING"] }, target: { siteKind: "SIGNAL" } },
        { operateAt: { gt: new Date(now - analysisMs) } },
      ],
    },
    select: { targetId: true, arrivalTime: true, operateAt: true },
  });
  const slots = flights
    .map((f) => ({
      targetId: f.operateAt ? null : f.targetId,
      readyAt: +(f.operateAt ?? f.arrivalTime) + analysisMs,
    }))
    .sort((a, b) => a.readyAt - b.readyAt);
  return { limit, slots, now, analysisMs };
}

export async function checkSurvey(tx: CommandTx, userId: string, targetId: string) {
  // Lock the site before the commander, just like the discovery reward.
  const site = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "SpaceObject" WHERE id=${targetId} AND "siteKind"='SIGNAL' FOR SHARE`;
  if (!site.length) throw Error("Another commander has already decoded this signal.");
  await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
  const { slots } = await surveyStatus(tx, userId);
  if (slots.some((s) => s.targetId === targetId))
    throw Error("You already have a Scanner heading to this signal.");
  if (slots.length >= limit) throw Error("Wait for survey analysis to finish.");
}
