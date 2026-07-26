import type { Member } from "../model/types";
import { encodeMinimalPng } from "./png-encoder";

export type TeamExportFormat = "svg" | "png";

const BOX_WIDTH = 160;
const BOX_HEIGHT = 48;
const H_GAP = 24;
const V_GAP = 56;
const MARGIN = 20;

interface PositionedMember {
  readonly member: Member;
  readonly x: number;
  readonly y: number;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&apos;");
}

function layoutMembers(members: readonly Member[]): {
  positions: PositionedMember[];
  width: number;
  height: number;
} {
  const sorted = [...members].sort((a, b) => a.id.localeCompare(b.id));
  const byId = new Map(sorted.map((member) => [member.id, member]));
  const childrenOf = new Map<string, Member[]>();
  const roots: Member[] = [];
  for (const member of sorted) {
    const parentId = member.reportsTo;
    if (parentId !== undefined && byId.has(parentId)) {
      const siblings = childrenOf.get(parentId) ?? [];
      siblings.push(member);
      childrenOf.set(parentId, siblings);
    } else {
      roots.push(member);
    }
  }

  const levels: Member[][] = [];
  const visited = new Set<string>();
  let frontier = roots;
  while (frontier.length > 0) {
    levels.push(frontier);
    const next: Member[] = [];
    for (const member of frontier) {
      if (visited.has(member.id)) {
        continue;
      }
      visited.add(member.id);
      for (const child of childrenOf.get(member.id) ?? []) {
        if (!visited.has(child.id)) {
          next.push(child);
        }
      }
    }
    frontier = next;
  }
  // Members caught in a reportsTo cycle never reach the frontier; append
  // them as an extra unattached row so the chart still accounts for them.
  const orphaned = sorted.filter((member) => !visited.has(member.id));
  if (orphaned.length > 0) {
    levels.push(orphaned);
  }

  const positions: PositionedMember[] = [];
  let maxRowWidth = 0;
  levels.forEach((level, levelIndex) => {
    const rowWidth = level.length * BOX_WIDTH + (level.length - 1) * H_GAP;
    maxRowWidth = Math.max(maxRowWidth, rowWidth);
    level.forEach((member, index) => {
      positions.push({
        member,
        x: index * (BOX_WIDTH + H_GAP),
        y: levelIndex * (BOX_HEIGHT + V_GAP),
      });
    });
  });

  const height =
    levels.length === 0 ? 0 : levels.length * BOX_HEIGHT + (levels.length - 1) * V_GAP;
  return { positions, width: maxRowWidth, height };
}

function buildSvg(members: readonly Member[]): string {
  const { positions, width, height } = layoutMembers(members);
  const posById = new Map(positions.map((entry) => [entry.member.id, entry]));

  const lines = positions
    .map((entry) => {
      const parentId = entry.member.reportsTo;
      if (parentId === undefined) {
        return null;
      }
      const parent = posById.get(parentId);
      if (parent === undefined) {
        return null;
      }
      const x1 = parent.x + MARGIN + BOX_WIDTH / 2;
      const y1 = parent.y + MARGIN + BOX_HEIGHT;
      const x2 = entry.x + MARGIN + BOX_WIDTH / 2;
      const y2 = entry.y + MARGIN;
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#94a3b8" stroke-width="1.5" />`;
    })
    .filter((line): line is string => line !== null);

  const boxes = positions.map((entry) => {
    const fill = entry.member.kind === "agent" ? "#8b5cf6" : "#2563eb";
    const x = entry.x + MARGIN;
    const y = entry.y + MARGIN;
    const centerX = x + BOX_WIDTH / 2;
    return [
      `<g>`,
      `<rect x="${x}" y="${y}" width="${BOX_WIDTH}" height="${BOX_HEIGHT}" rx="6" fill="${fill}" />`,
      `<text x="${centerX}" y="${y + 20}" text-anchor="middle" font-size="13" fill="#ffffff" font-family="sans-serif">${escapeXml(entry.member.name)}</text>`,
      `<text x="${centerX}" y="${y + 36}" text-anchor="middle" font-size="10" fill="#e2e8f0" font-family="sans-serif">${escapeXml(entry.member.kind)}</text>`,
      `</g>`,
    ].join("");
  });

  const totalWidth = Math.max(1, width) + MARGIN * 2;
  const totalHeight = Math.max(1, height) + MARGIN * 2;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${totalHeight}" viewBox="0 0 ${totalWidth} ${totalHeight}">`,
    `<rect width="100%" height="100%" fill="#ffffff" />`,
    ...lines,
    ...boxes,
    `</svg>`,
    "",
  ].join("\n");
}

const PNG_WIDTH = 240;
const PNG_HEIGHT = 160;
const BAR_WIDTH = 60;
const BAR_BOTTOM_MARGIN = 10;
const BAR_MAX_HEIGHT = PNG_HEIGHT - 20;

function drawBar(
  rgba: Uint8Array,
  x: number,
  count: number,
  maxCount: number,
  color: readonly [number, number, number, number],
): void {
  const barHeight = Math.round((count / maxCount) * BAR_MAX_HEIGHT);
  const top = PNG_HEIGHT - BAR_BOTTOM_MARGIN - barHeight;
  for (let y = Math.max(0, top); y < PNG_HEIGHT - BAR_BOTTOM_MARGIN; y += 1) {
    for (let dx = 0; dx < BAR_WIDTH; dx += 1) {
      const px = x + dx;
      if (px < 0 || px >= PNG_WIDTH) {
        continue;
      }
      const index = (y * PNG_WIDTH + px) * 4;
      rgba[index] = color[0];
      rgba[index + 1] = color[1];
      rgba[index + 2] = color[2];
      rgba[index + 3] = color[3];
    }
  }
}

/**
 * Minimal deterministic bar chart (human vs. agent Member counts). This is
 * intentionally geometric rather than a pixel copy of the SVG chart: adding
 * a raster/text renderer as a runtime dependency was avoided per the
 * dependency policy, so PNG stays a lightweight built-in-only fallback.
 */
function buildPng(members: readonly Member[]): Uint8Array {
  const rgba = new Uint8Array(PNG_WIDTH * PNG_HEIGHT * 4).fill(255);
  const humanCount = members.filter((member) => member.kind === "human").length;
  const agentCount = members.filter((member) => member.kind === "agent").length;
  const maxCount = Math.max(1, humanCount, agentCount);
  drawBar(rgba, 40, humanCount, maxCount, [37, 99, 235, 255]);
  drawBar(rgba, 140, agentCount, maxCount, [139, 92, 246, 255]);
  return encodeMinimalPng(PNG_WIDTH, PNG_HEIGHT, rgba);
}

export function exportTeam(
  members: readonly Member[],
  format: TeamExportFormat,
): string | Uint8Array {
  switch (format) {
    case "svg":
      return buildSvg(members);
    case "png":
      return buildPng(members);
    default: {
      const exhaustive: never = format;
      throw new Error(`Unsupported team export format: ${String(exhaustive)}`);
    }
  }
}
