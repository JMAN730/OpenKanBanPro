#!/usr/bin/env node

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const workspace = resolve(import.meta.dirname, "..");
const outputDirectory = join(workspace, "artifacts");
mkdirSync(outputDirectory, { recursive: true });

const packageName = JSON.parse(
  readFileSync(join(workspace, "package.json"), "utf8"),
).name;
if (typeof packageName !== "string" || packageName.length === 0) {
  throw new Error("package.json is missing a usable name field");
}

const npmCli = process.env.npm_execpath;
if (!npmCli) {
  throw new Error("npm_execpath is unavailable; run this script through npm");
}

function generate(filename, extraArguments = []) {
  const result = spawnSync(
    process.execPath,
    [
      npmCli,
      "sbom",
      "--sbom-format",
      "cyclonedx",
      "--sbom-type",
      "application",
      "--package-lock-only",
      ...extraArguments,
    ],
    {
      cwd: workspace,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      shell: false,
    },
  );

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0 || !result.stdout) {
    throw new Error(`npm sbom failed with exit code ${result.status ?? 1}`);
  }
  const document = JSON.parse(result.stdout);
  if (
    document.bomFormat !== "CycloneDX" ||
    !Array.isArray(document.components) ||
    document.components.length === 0 ||
    document.metadata?.component === undefined
  ) {
    throw new Error(`npm sbom produced an invalid ${filename}`);
  }
  // npm may label the root component from the worktree folder; pin package.json.
  document.metadata.component.name = packageName;
  writeFileSync(
    join(outputDirectory, filename),
    `${JSON.stringify(document, null, 2)}\n`,
    "utf8",
  );
}

generate("sbom.runtime.cdx.json", ["--omit", "dev"]);
generate("sbom.build.cdx.json");
console.log("generated runtime and build CycloneDX SBOMs");
