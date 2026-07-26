#!/usr/bin/env node

import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import process from "node:process";

const workspace = resolve(import.meta.dirname, "..");
const node = process.execPath;
const children = new Set();

function run(modulePath, arguments_, environment = {}) {
  const child = spawn(node, [modulePath, ...arguments_], {
    cwd: workspace,
    env: { ...process.env, ...environment },
    shell: false,
    stdio: "inherit",
  });
  children.add(child);
  child.once("exit", () => children.delete(child));
  return child;
}

function stop(exitCode = 0) {
  for (const child of children) {
    child.kill();
  }
  process.exit(exitCode);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => stop(0));
}

const tsup = run(join(workspace, "node_modules", "tsup", "dist", "cli-default.js"), [
  "--config",
  "tsup.config.ts",
]);
const buildStatus = await new Promise((resolveStatus) => tsup.once("exit", resolveStatus));
if (buildStatus !== 0) {
  stop(typeof buildStatus === "number" ? buildStatus : 1);
}

const vite = run(join(workspace, "node_modules", "vite", "bin", "vite.js"), []);
const deadline = Date.now() + 30_000;
let ready = false;
while (Date.now() < deadline) {
  try {
    const response = await fetch("http://127.0.0.1:5173");
    if (response.ok) {
      ready = true;
      break;
    }
  } catch {
    // The development server is still starting.
  }
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
}

if (!ready) {
  console.error("Vite did not become ready within 30 seconds");
  stop(1);
}

const electron = run(
  join(workspace, "node_modules", "electron", "cli.js"),
  ["."],
  { OPEN_KANBAN_DEV_SERVER_URL: "http://127.0.0.1:5173" },
);
electron.once("exit", (code) => stop(code ?? 0));
vite.once("exit", (code) => {
  if (code !== 0) {
    stop(code ?? 1);
  }
});

