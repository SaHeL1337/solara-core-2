import { resetDatabase } from "./reset";
import { afterAll, beforeEach, inject, vi } from "vitest";
import { prisma } from "../lib/prisma";
import { clearSessions } from "./identity";

vi.mock("../middleware/auth", () => import("./identity"));

beforeEach(async () => {
  clearSessions();
  const expected = inject("testDatabase");
  await resetDatabase(expected);
});

afterAll(async () => {
  await prisma.$disconnect();
});
