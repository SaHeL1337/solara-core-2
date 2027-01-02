import { expect, it, vi } from "vitest";
import { prisma } from "../../lib/prisma";
import { colony } from "../../tests/colony";
import { getSpaceObjectReport } from "./map.service";
import { resourceEstimate } from "./resourceEstimate";

const now = Date.parse("2027-01-02T12:00:00Z");
const retry = new Date(now - 1000);
const resources = { titanium: 100, silicate: 200, isotope: 300 };
const buildings = [
  { type: "TITANIUM_MINE", level: 1 },
  { type: "SILICATE_MINE", level: 2 },
  { type: "ISOTOPE_COLLECTOR", level: 0 },
  { type: "STORAGE", level: 4 },
];
const times = {
  buildings: new Date(now - 86400000).toISOString(),
  resources: new Date(now - 1800000).toISOString(),
};
const data = { resources, buildings, times, ownerId: "Orion", failed: true };

it("projects base rates from stock time across a partial scan and failed retry", () => {
  expect(resourceEstimate(data, retry, now)).toEqual({ titanium: 327.5, silicate: 375, isotope: 300 });
  expect(resourceEstimate(data, retry, now + 900000)).toEqual({
    titanium: 441.25, silicate: 462.5, isotope: 300,
  });
  expect(data.resources.titanium).toBe(100);
});

it("respects known storage, level zero, and stock already above capacity", () => {
  expect(resourceEstimate({
    ...data, resources: { ...resources, silicate: 20000 },
  }, retry, now + 172800000)).toEqual({ titanium: 16700, silicate: 20000, isotope: 300 });
  expect(resourceEstimate({ ...data, buildings: buildings.slice(0, 1) }, retry, now + 86400000))
    .toEqual({ titanium: 4500, silicate: 200, isotope: 300 });
});

it("keeps historical values when observations are missing, future or invalid", () => {
  for (const intel of [
    { resources }, { buildings }, { ...data, buildings: [] },
    { ...data, times: { resources: "invalid" } },
    { ...data, times: { resources: new Date(now + 1).toISOString() } },
    { ...data, times: { ...times, buildings: new Date(now + 1).toISOString() } },
  ]) expect(resourceEstimate(intel, retry, now)).toBeUndefined();
});

it("reads only the viewer's observations and drops projections when ownership changes", async () => {
  vi.setSystemTime(new Date(now));
  try {
    await colony("Helios", "Aster", 10);
    await colony("Luna", "Orion", 22);
    await prisma.scanReport.create({
      data: { userId: "Aster", planetId: "Luna", createdAt: retry, data },
    });
    const read = () => getSpaceObjectReport("Aster", "Luna");
    const initial = await read();
    expect(initial?.estimate).toMatchObject({ titanium: 327.5 });
    await prisma.planet.update({
      where: { id: "Luna" },
      data: {
        storageCapacity: 1, marketRoom: { titanium: 99 },
        buildings: { create: { type: "TITANIUM_MINE", level: 24 } },
        spaceObject: { update: { titanium: 0, updatedAt: new Date(0) } },
      },
    });
    expect(await read()).toEqual(initial);
    expect(await prisma.spaceObject.findUnique({ where: { id: "Luna" } })).toMatchObject({
      titanium: 0, updatedAt: new Date(0),
    });
    expect(await getSpaceObjectReport("Orion", "Luna")).toBeNull();
    await prisma.scanReport.updateMany({
      data: { data: { ...data, resources: { ...resources, titanium: 1 } } },
    });
    expect((await read())?.estimate?.titanium).toBe(228.5);
    await prisma.planet.update({ where: { id: "Luna" }, data: { ownerId: "Aster" } });
    expect(await read()).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
