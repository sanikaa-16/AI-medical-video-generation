import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      // "server-only" throws outside a React Server Component bundle.
      "server-only": `${root}tests/stubs/server-only.ts`,
      "@": root.replace(/\/$/, ""),
    },
  },
  test: { environment: "node", include: ["tests/**/*.test.ts"], testTimeout: 30_000 },
});
