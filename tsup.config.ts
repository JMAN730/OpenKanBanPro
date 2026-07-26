import { defineConfig, type Options } from "tsup";

const shared: Options = {
  outDir: "dist",
  format: ["cjs"],
  outExtension: () => ({ js: ".cjs" }),
  target: "node24",
  platform: "node",
  splitting: false,
  sourcemap: true,
  dts: false,
};

export default defineConfig([
  {
    ...shared,
    entry: {
      "main/main": "src/desktop/main/index.ts",
      "cli/index": "src/cli/index.ts",
    },
    clean: true,
    external: ["electron", "node-pty"],
  },
  {
    ...shared,
    entry: {
      "preload/preload": "src/desktop/preload/index.ts",
    },
    clean: false,
    external: ["electron"],
    noExternal: ["zod"],
  },
]);
