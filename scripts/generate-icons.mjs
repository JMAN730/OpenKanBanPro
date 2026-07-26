#!/usr/bin/env node

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { Resvg } from "@resvg/resvg-js";

const workspace = resolve(import.meta.dirname, "..");
const source = join(workspace, "assets", "icon.svg");
const iconDirectory = join(workspace, "assets", "icons");
const sizes = [16, 24, 32, 48, 64, 128, 256, 512];

mkdirSync(iconDirectory, { recursive: true });

const svg = readFileSync(source, "utf8");
const render = (size) =>
  new Resvg(svg, {
    fitTo: { mode: "width", value: size },
  })
    .render()
    .asPng();

writeFileSync(join(workspace, "assets", "icon.png"), render(1024));
for (const size of sizes) {
  writeFileSync(join(iconDirectory, `icon-${size}.png`), render(size));
}

console.log(`generated ${sizes.length + 1} icon assets`);
