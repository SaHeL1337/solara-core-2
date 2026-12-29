import { expect, inject, it } from "vitest";
import { prisma } from "../lib/prisma";
import { assertTarget } from "./target";
import { resetDatabase } from "./reset";

it("rejects foreign, missing and malformed test targets before connecting", () => {
  const db = inject("testDatabase");
  for (const url of [
    "",
    "postgresql://localhost/db",
    db.url.replace("127.0.0.1", "example.invalid"),
    db.url + "?host=elsewhere",
    db.url.replace(db.name, "postgres"),
  ]) {
    expect(() => assertTarget({ ...db, url })).toThrow("disposable test database");
  }
  expect(() => assertTarget({ ...db, marker: "" })).toThrow();
});

it("leaves data untouched when the server marker or environment does not match the test run", async () => {
  const db = inject("testDatabase");
  await prisma.user.create({ data: { id: "untouched" } });
  const marker = db.marker[0] === "a" ? "b" : "a";
  await expect(resetDatabase({ ...db, marker: marker + db.marker.slice(1) })).rejects.toThrow(
    "unverified database",
  );
  try {
    process.env.DATABASE_URL = "postgresql://invalid.invalid/other";
    await expect(resetDatabase(db)).rejects.toThrow("URL changed");
  } finally {
    process.env.DATABASE_URL = db.url;
  }
  expect(await prisma.user.count()).toBe(1);
  await resetDatabase(db);
  expect(await prisma.user.count()).toBe(0);
});
