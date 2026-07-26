#!/usr/bin/env node

const requiredByPlatform = {
  darwin: [
    "CSC_LINK",
    "CSC_KEY_PASSWORD",
    "APPLE_ID",
    "APPLE_APP_SPECIFIC_PASSWORD",
    "APPLE_TEAM_ID",
    "OPEN_KANBAN_UPDATE_BASE_URL",
  ],
  win32: [
    "WIN_CSC_LINK",
    "WIN_CSC_KEY_PASSWORD",
    "OPEN_KANBAN_UPDATE_BASE_URL",
  ],
};

const required = requiredByPlatform[process.platform] ?? [];
const missing = required.filter((name) => !process.env[name]?.trim());

if (missing.length > 0) {
  console.error(`release environment missing: ${missing.join(", ")}`);
  process.exitCode = 1;
} else {
  console.log("release environment OK");
}
