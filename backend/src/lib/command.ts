import { Prisma } from "../generated/prisma";
import { prisma } from "./prisma";

export type CommandTx = Prisma.TransactionClient;

// A scheduled order needs to commit its receipt and the player's command together.
// Ordinary HTTP callers continue to open the original, independent transaction.
export function command<T>(
  tx: CommandTx | undefined,
  run: (client: CommandTx) => Promise<T>,
  options?: { timeout: number },
) {
  return tx ? run(tx) : prisma.$transaction(run, options);
}
