#!/usr/bin/env node

import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workspace = resolve(import.meta.dirname, "..");
const checkerPath = fileURLToPath(import.meta.url);
const errors = [];
const textExtensions = new Set([
  ".cjs",
  ".css",
  ".html",
  ".js",
  ".json",
  ".jsx",
  ".mjs",
  ".md",
  ".scss",
  ".svg",
  ".ts",
  ".tsx",
  ".yaml",
  ".yml",
]);
const productRoots = [
  ".github",
  "assets",
  "CONTRIBUTING.md",
  "docs",
  "NOTICE",
  "package.json",
  "README.md",
  "SECURITY.md",
  "scripts",
  "src",
  "tests",
];
const forbiddenPaths = [
  "work/recovered",
  "app.asar",
  "dist/kanban-pro",
  "GoodGuyApps",
];
const forbiddenProductPatterns = [
  { expression: /kanban\s*pro\b/i, label: "reference product name" },
  { expression: /kanbanpro:\/\//i, label: "reference URL scheme" },
  { expression: /goodguyapps/i, label: "reference vendor identity" },
  { expression: /donkruger[\\/]kanban/i, label: "reference repository identity" },
];

function visit(path) {
  if (resolve(path) === checkerPath) {
    return;
  }
  const stats = lstatSync(path);
  if (stats.isSymbolicLink()) {
    errors.push(`${relative(workspace, path)} is a forbidden symbolic link`);
    return;
  }
  if (stats.isDirectory()) {
    for (const entry of readdirSync(path)) {
      visit(join(path, entry));
    }
    return;
  }

  if (!textExtensions.has(extname(path).toLowerCase())) {
    return;
  }

  const content = readFileSync(path, "utf8");
  for (const { expression, label } of forbiddenProductPatterns) {
    if (expression.test(content)) {
      errors.push(`${relative(workspace, path)} contains ${label}`);
    }
  }
}

for (const forbiddenPath of forbiddenPaths) {
  if (existsSync(join(workspace, forbiddenPath))) {
    errors.push(`release tree contains forbidden path ${forbiddenPath}`);
  }
}

for (const productRoot of productRoots) {
  const path = join(workspace, productRoot);
  if (existsSync(path)) {
    visit(path);
  }
}

if (errors.length > 0) {
  console.error("clean-room check FAILED");
  for (const error of errors) {
    console.error(` - ${error}`);
  }
  process.exitCode = 1;
} else {
  console.log("clean-room check OK");
}
