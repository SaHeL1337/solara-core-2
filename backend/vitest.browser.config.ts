import { defineConfig } from "vitest/config";
import config from "./vitest.config";

export default defineConfig({
  ...config,
  test: {
    ...config.test,
    include: ["src/tests/browser/**/*.browser.ts"],
    testTimeout: 60000,
    hookTimeout: 90000,
  },
});
