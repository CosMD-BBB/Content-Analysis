import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, ".") } },
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    fileParallelism: false,
    testTimeout: 20000,
    env: { TZ: "UTC", BCRYPT_COST: "4", SECRET_KEY: "test-secret-key-0123456789abcdef0123456789", APP_URL: "https://cs.test" },
  },
});
