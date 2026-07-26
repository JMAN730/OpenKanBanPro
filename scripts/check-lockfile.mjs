#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const workspace = resolve(import.meta.dirname, "..");
const manifest = JSON.parse(
  readFileSync(join(workspace, "package.json"), "utf8"),
);
const lock = JSON.parse(
  readFileSync(join(workspace, "package-lock.json"), "utf8"),
);
const errors = [];
const exactVersion = /^(?:\d+\.){2}\d+(?:-[0-9A-Za-z.-]+)?$/u;

for (const section of ["dependencies", "devDependencies"]) {
  for (const [name, version] of Object.entries(manifest[section] ?? {})) {
    if (typeof version !== "string" || !exactVersion.test(version)) {
      errors.push(`${section}.${name} is not an exact registry version: ${version}`);
    }
  }
}

for (const [name, version] of Object.entries(manifest.overrides ?? {})) {
  if (typeof version !== "string" || !exactVersion.test(version)) {
    errors.push(`overrides.${name} is not an exact registry version: ${version}`);
  }
}

for (const [packagePath, metadata] of Object.entries(lock.packages ?? {})) {
  if (!packagePath.startsWith("node_modules/")) {
    continue;
  }
  if (metadata.link === true) {
    errors.push(`${packagePath} is an unexpected package link`);
    continue;
  }
  if (
    typeof metadata.resolved !== "string" ||
    !metadata.resolved.startsWith("https://registry.npmjs.org/")
  ) {
    errors.push(`${packagePath} does not resolve through the npm registry`);
  }
  if (
    typeof metadata.integrity !== "string" ||
    !metadata.integrity.startsWith("sha512-")
  ) {
    errors.push(`${packagePath} lacks a SHA-512 lockfile integrity`);
  }
}

if (errors.length > 0) {
  console.error("lockfile policy check FAILED");
  for (const error of errors) {
    console.error(` - ${error}`);
  }
  process.exitCode = 1;
} else {
  console.log("lockfile policy check OK");
}
