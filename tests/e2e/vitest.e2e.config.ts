import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "node",
    include: ["tests/e2e/**/*.e2e.ts"],
    globals: false,
    // Whole-game scenarios take 4 to 6 seconds, longer when the PC is busy.
    testTimeout: 20_000,
  },
});
