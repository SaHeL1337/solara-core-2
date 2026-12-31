import { prisma } from "../../lib/prisma";
export { colony } from "../colony";
import type { Page } from "playwright";
import { button, submit } from "./game";

export async function launch(page: Page, name = "Dispatch"): Promise<string> {
  const { data } = await submit(page, "fleet/dispatch", () => button(page, name).click());
  return data.id;
}
export const planet = (id: string) => prisma.planet.findUniqueOrThrow({ where: { id } });
export const movement = (id: string) => prisma.fleetMovement.findUniqueOrThrow({ where: { id } });
export async function reports(recipientId: string, tag: string) {
  const rows = await prisma.message.findMany({ where: { recipientId, tags: { has: tag } } });
  return rows.map((m) => JSON.parse(m.body));
}
