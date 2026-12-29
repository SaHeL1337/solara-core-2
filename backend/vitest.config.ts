import { defineConfig } from "vitest/config";

export default defineConfig({
  envDir: false,
  test: {
    include: ["src/**/*.test.ts"],
    globalSetup: ["src/tests/database.ts"],
    setupFiles: ["src/tests/target.ts", "src/tests/setup.ts"],
    sequence: { setupFiles: "list" },
    fileParallelism: false,
    globals: true,
  },
});
