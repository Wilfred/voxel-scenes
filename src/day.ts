export type Season = "blossom" | "harvest";

export function orchardSeason(date: Date): Season {
  const month = date.getMonth();
  if (month === 3 || month === 4) return "blossom";
  return "harvest";
}

export const daylight = [
  { key: "sunrise", label: "Sunrise", before: 8 },
  { key: "morning", label: "Morning", before: 11 },
  { key: "midday", label: "Midday", before: 15 },
  { key: "evening", label: "Evening", before: 18 },
  { key: "sunset", label: "Sunset", before: 24 },
] as const;

export function daylightIndex(light: string | null, hour: number): number {
  const index = daylight.findIndex(stop => (light === "auto" ? hour < stop.before : light === stop.key));
  return index >= 0 ? index : daylight.findIndex(stop => stop.key === "midday");
}
