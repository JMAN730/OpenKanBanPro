#!/usr/bin/env node

import { createHash } from "node:crypto";
import { createReadStream, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import process from "node:process";

const workspace = resolve(import.meta.dirname, "..");
const outputRoot = join(workspace, "out");
const artifactRoot = join(workspace, "artifacts");
const releaseExtensions = new Set([
  ".blockmap",
  ".dmg",
  ".exe",
  ".json",
  ".sha256",
  ".yml",
  ".zip",
]);

function collect(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`refusing symlink in package output: ${path}`);
    }
    if (entry.isDirectory()) {
      files.push(...collect(path));
    } else if (entry.isFile()) {
      const relativeName = relative(outputRoot, path).replaceAll("\\", "/");
      const [topDirectory] = relativeName.split("/");
      const isUnpackedApplication =
        topDirectory === "win-unpacked" ||
        topDirectory === "linux-unpacked" ||
        topDirectory === "mac" ||
        topDirectory?.startsWith("mac-") === true;
      if (
        !isUnpackedApplication &&
        !entry.name.startsWith("builder-") &&
        releaseExtensions.has(extname(entry.name).toLowerCase())
      ) {
        files.push(path);
      } else if (
        isUnpackedApplication &&
        (entry.name === "open-kanban.exe" ||
          entry.name === "Open Kanban.exe" ||
          entry.name === "open-kanban.app")
      ) {
        // `electron-builder --dir` only emits unpacked trees; checksum the app binary.
        files.push(path);
      }
    }
  }
  return files;
}

async function digest(path) {
  const hash = createHash("sha256");
  await new Promise((resolveStream, rejectStream) => {
    const stream = createReadStream(path);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", rejectStream);
    stream.on("end", resolveStream);
  });
  return hash.digest("hex");
}

if (!statSync(outputRoot, { throwIfNoEntry: false })?.isDirectory()) {
  throw new Error("out/ does not exist; build packages before checksums");
}

const supportingFiles = [
  join(workspace, "LICENSE"),
  join(workspace, "NOTICE"),
  join(artifactRoot, "sbom.runtime.cdx.json"),
  join(artifactRoot, "sbom.build.cdx.json"),
];
for (const path of supportingFiles) {
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`required release input is missing: ${relative(workspace, path)}`);
  }
}

const packagedFiles = collect(outputRoot);
if (packagedFiles.length === 0) {
  throw new Error("no release artifacts found under out/");
}
const files = [...packagedFiles, ...supportingFiles].sort((left, right) =>
  left.localeCompare(right),
);

const lines = [];
const names = new Set();
for (const path of files) {
  const name = basename(path);
  if (names.has(name)) {
    throw new Error(`duplicate release artifact basename: ${name}`);
  }
  names.add(name);
  lines.push(`${await digest(path)}  ${name}`);
}

mkdirSync(artifactRoot, { recursive: true });
const output = join(
  artifactRoot,
  `SHA256SUMS-${process.platform}-${process.arch}.txt`,
);
writeFileSync(output, `${lines.join("\n")}\n`, "utf8");
console.log(`wrote ${basename(output)} for ${files.length} release artifacts`);
