#!/usr/bin/env node

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import parseSpdxExpression from "spdx-expression-parse";

const workspace = resolve(import.meta.dirname, "..");
const lockPath = join(workspace, "package-lock.json");
const allowed = new Set([
  "0BSD",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BlueOak-1.0.0",
  "CC0-1.0",
  "ISC",
  "MIT",
  "MIT-0",
  "MPL-2.0",
  "Python-2.0",
  "Unicode-3.0",
  "Unlicense",
  "Zlib",
]);
const reviewedExceptions = new Map([
  ["caniuse-lite", "CC-BY-4.0"],
  ["khroma", "MIT"],
  ["spdx-exceptions", "CC-BY-3.0"],
  ["truncate-utf8-bytes", "WTFPL"],
]);

function isAllowedExpression(node) {
  if ("license" in node) {
    const identifier = node.exception
      ? `${node.license} WITH ${node.exception}`
      : node.license;
    return allowed.has(identifier);
  }

  if (node.conjunction === "and") {
    return isAllowedExpression(node.left) && isAllowedExpression(node.right);
  }

  return isAllowedExpression(node.left) || isAllowedExpression(node.right);
}

if (!existsSync(lockPath)) {
  console.error("license check FAILED: package-lock.json is missing");
  process.exit(1);
}

const lock = JSON.parse(readFileSync(lockPath, "utf8"));
const errors = [];

for (const [packagePath, metadata] of Object.entries(lock.packages ?? {})) {
  if (!packagePath.startsWith("node_modules/")) {
    continue;
  }

  const manifestPath = join(workspace, packagePath, "package.json");
  if (!existsSync(manifestPath)) {
    if (metadata.optional === true) {
      continue;
    }
    errors.push(`${packagePath}: installed manifest is missing`);
    continue;
  }

  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const packageName = manifest.name ?? packagePath;
  const license =
    manifest.license ??
    metadata.license ??
    reviewedExceptions.get(packageName);
  if (typeof license !== "string" || license.trim() === "") {
    errors.push(`${packageName}: license is missing`);
    continue;
  }

  const reviewedLicense = reviewedExceptions.get(packageName);
  let isAllowed = reviewedLicense === license;
  if (!isAllowed) {
    try {
      isAllowed = isAllowedExpression(parseSpdxExpression(license));
    } catch {
      errors.push(`${packageName}: ${license} is not a valid SPDX expression`);
      continue;
    }
  }

  if (!isAllowed) {
    errors.push(`${packageName}: ${license} is not allowlisted`);
  }
}

if (errors.length > 0) {
  console.error("dependency license check FAILED");
  for (const error of errors) {
    console.error(` - ${error}`);
  }
  process.exitCode = 1;
} else {
  console.log("dependency license check OK");
}
