export type Locale = "en-US" | "en-GB";

const enUS = {
  project: "Project",
  projects: "Projects",
  color: "Color",
  favorite: "Favorite",
  center: "Center",
  canceled: "Canceled",
  save: "Save changes",
  saved: "All changes saved",
} as const;

const enGB: Record<keyof typeof enUS, string> = {
  project: "Project",
  projects: "Projects",
  color: "Colour",
  favorite: "Favourite",
  center: "Centre",
  canceled: "Cancelled",
  save: "Save changes",
  saved: "All changes saved",
};

export const catalogs: Record<Locale, Record<keyof typeof enUS, string>> = {
  "en-US": enUS,
  "en-GB": enGB,
};

export function translate(
  locale: Locale,
  key: keyof typeof enUS,
): string {
  return catalogs[locale][key] ?? enGB[key];
}
