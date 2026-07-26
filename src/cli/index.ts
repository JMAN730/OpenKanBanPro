#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";

import packageJson from "../../package.json" with { type: "json" };
import { createProjectEngine } from "../core";
import { RuntimeDetector } from "../desktop/main/runtime-detection";
import { AgentInstructionFiles } from "./agent-files";
import { runCli, type CliDependencies, type CliIo } from "./runner";

const CONFIG_ROOT = join(homedir(), ".open-kanban");

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function readOrCreateMachineId(): Promise<string> {
  const path = join(CONFIG_ROOT, "machine-id");
  try {
    const existing = (await readFile(path, "utf8")).trim();
    if (existing.length > 0) {
      return existing;
    }
  } catch {
    // No machine id on disk yet; create one below.
  }
  const id = randomUUID();
  await mkdir(CONFIG_ROOT, { recursive: true });
  await writeFile(path, `${id}\n`, "utf8");
  return id;
}

function stdIo(): CliIo {
  return {
    stdout: {
      write(value) {
        process.stdout.write(value);
      },
    },
    stderr: {
      write(value) {
        process.stderr.write(value);
      },
    },
    isTTY: process.stdin.isTTY === true && process.stdout.isTTY === true,
    async confirm(question) {
      if (process.stdin.isTTY !== true || process.stdout.isTTY !== true) {
        return false;
      }
      const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      try {
        const answer = await rl.question(`${question} [y/N] `);
        return /^y(es)?$/i.test(answer.trim());
      } finally {
        rl.close();
      }
    },
  };
}

function createSync(): CliDependencies["sync"] {
  return {
    async detect(projectRoot) {
      const hasGit = await pathExists(join(projectRoot, ".git"));
      return { provider: hasGit ? "git" : "none" };
    },
    async status(projectRoot) {
      const hasGit = await pathExists(join(projectRoot, ".git"));
      return {
        state: hasGit ? "not_configured" : "unavailable",
        provider: hasGit ? "git" : "none",
      };
    },
    apply() {
      return Promise.reject(
        new Error("Sync is not configured for this Project."),
      );
    },
  };
}

async function buildDependencies(): Promise<CliDependencies> {
  const machineId = await readOrCreateMachineId();
  return {
    version: packageJson.version,
    actor: { machineId },
    projectEngine: createProjectEngine({
      recoveryStoreRoot: join(CONFIG_ROOT, "recovery"),
    }),
    runtimeDetector: new RuntimeDetector(),
    agentFiles: new AgentInstructionFiles(),
    sync: createSync(),
  };
}

async function main(): Promise<void> {
  const dependencies = await buildDependencies();
  const exitCode = await runCli(process.argv.slice(2), dependencies, stdIo());
  process.exitCode = exitCode;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`open-kanban: unexpected error: ${message}\n`);
  process.exitCode = 1;
});
