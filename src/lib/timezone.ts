// Presentation timezone only. Keep API/database timestamps in UTC.
export const DISPLAY_TIMEZONE = "Asia/Jakarta";

export function formatWib(value?: string | Date | null): string {
  if (!value) return "Not recorded";
  const date = typeof value === "string" ? new Date(value) : value;
  if (!Number.isFinite(date.getTime())) return "Not recorded";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: DISPLAY_TIMEZONE, day: "2-digit", month: "short",
    year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(date) + " WIB";
}

export function formatWibDate(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (!Number.isFinite(date.getTime())) return "Not recorded";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: DISPLAY_TIMEZONE, day: "2-digit", month: "short", year: "numeric",
  }).format(date);
}

export function wibDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: DISPLAY_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const part = (key: string) => parts.find(p => p.type === key)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
