import { expect, it } from "vitest";
import { player, button, fits } from "./game";
import { colony } from "./universe";
import { prisma } from "../../lib/prisma";

it("keeps the same lexical order and active ID when switching to paginated planets", async () => {
  const bases = ["010", "002", "Base2", "Base10", "001", "Base1"];
  for (let i = 0; i < 30; i++) await colony(bases[i] ?? "World" + i, "Aster", i + 1);
  await prisma.researchedNode.createMany({
    data: ["PRODUCTION_1", "PLANNING"].map((nodeId) => ({ nodeId, userId: "Aster" })),
  });
  await prisma.tag.create({
    data: {
      userId: "Aster",
      name: "Outposts",
      planets: { connect: [{ id: "Base2" }, { id: "Base10" }] },
    },
  });
  const page = await player("Aster");
  await page.goto("/buildings");
  const picker = page.getByLabel("Active planet", { exact: true });
  await picker.waitFor();
  const first = ["001", "002", "010", "Base1", "Base10", "Base2"];
  expect((await picker.locator("option").allTextContents()).slice(0, 6)).toEqual(first);
  await picker.selectOption("Base2");
  await expect.poll(() => page.evaluate(() => Object.values(localStorage).includes("Base2"))).toBe(true);
  await colony("003", "Aster", 31);
  await page.reload();
  const toggle = button(page, "Switch planet");
  await toggle.waitFor();
  expect(await toggle.innerText()).toBe("Base2");
  await toggle.click();
  const panel = page.getByRole("dialog");
  const rows = panel.locator("button strong");
  expect((await rows.allTextContents()).slice(0, 7)).toEqual(["001", "002", "003", ...first.slice(2)]);
  await fits(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await fits(page);
  await button(panel, "Next").click();
  expect((await rows.allTextContents())[0]).toBe("World13");
  await panel.getByLabel("Find a colony").fill("base");
  expect(await rows.allTextContents()).toEqual(first.slice(3));
  await panel.getByLabel("Group").selectOption({ label: "Outposts" });
  expect(await rows.allTextContents()).toEqual(["Base10", "Base2"]);
  await rows.first().click();
  await panel.waitFor({ state: "hidden" });
  await expect.poll(() => toggle.innerText()).toBe("Base10");
});
