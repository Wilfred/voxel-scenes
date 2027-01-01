// The static wallpapers the site publishes daily, shared by the CI renderer
// and the desktop wallpaper script.

// 1080x2424 is a Pixel 9 in portrait.
export const wallpaperSizes = ["2560x1600", "1920x1080", "1080x2424"];

// The calendar date in the local time zone, as YYYY-MM-DD.
export function civilDay(date: Date): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-");
}

// The wallpapers show the Christmas scene from 10 to 29 December and the
// Antarctic scene from 30 December to 27 January, all inclusive, and the page's
// default scene the rest of the year.
export function wallpaperScene(date: Date): "antarctic" | "christmas" | undefined {
  const month = date.getMonth();
  const day = date.getDate();
  if ((month === 11 && day >= 30) || (month === 0 && day <= 27)) return "antarctic";
  if (month === 11 && day >= 10) return "christmas";
  return undefined;
}

export function wallpaperPath(date: Date, light: string, size: string): string {
  return `wallpapers/${civilDay(date)}/${light}-${size}.png`;
}
