#!/usr/bin/env node

import process from "node:process";

import { spawn } from "node-pty";

const marker = "open-kanban-native-runtime-ok";
const executable =
  process.platform === "win32"
    ? (process.env.ComSpec ?? "C:\\Windows\\System32\\cmd.exe")
    : "/bin/sh";
const arguments_ =
  process.platform === "win32"
    ? ["/d", "/c", `echo ${marker}`]
    : ["-c", `printf '%s\\n' '${marker}'`];

const terminal = spawn(executable, arguments_, {
  name: "xterm-256color",
  cols: 80,
  rows: 24,
  cwd: process.cwd(),
  env: process.env,
  useConpty: process.platform === "win32",
});

let output = "";
const timeout = setTimeout(() => {
  terminal.kill();
  console.error("native PTY smoke check timed out");
  process.exit(1);
}, 5_000);

terminal.onData((data) => {
  output += data;
});

terminal.onExit(({ exitCode }) => {
  clearTimeout(timeout);
  if (exitCode !== 0 || !output.includes(marker)) {
    console.error(`native PTY smoke check failed with exit code ${exitCode}`);
    process.exit(1);
  }
  console.log("native PTY smoke check OK");
  process.exit(0);
});
