// The static wallpapers the site publishes daily, shared by the CI renderer
// and the desktop wallpaper script.

// 1080x2424 is a Pixel 9 in portrait.
export const wallpaperSizes = ["2560x1600", "1920x1080", "1080x2424"];

// The calendar date in the local time zone, as YYYY-MM-DD.
export function civilDay(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-");
}

// From 10 December to New Year's Day inclusive, the wallpapers show the
// Christmas scene instead of the page's default.
export function wallpaperScene(date: Date) {
  const month = date.getMonth();
  const day = date.getDate();
  return (month === 11 && day >= 10) || (month === 0 && day === 1) ? "christmas" : undefined;
}

export function wallpaperPath(date: Date, light: string, size: string) {
  return `wallpapers/${civilDay(date)}/${light}-${size}.png`;
}
