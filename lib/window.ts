export type ReportWindow = { start: number; end: number };

export function reportWindow(end = Date.now(), hours = 24): ReportWindow {
  return { start: end - hours * 3_600_000, end };
}

// A week is enough to recover from a laptop that slept through a weekend
// without making the first run after a long absence scan a whole year.
export const maxCatchUpHours = 168;

// The window always reaches back the normal lookback. When the last successful
// run is older than that, it starts there instead, so a missed day is caught up.
export function catchUpWindow(
  lastSuccessEnd: number | undefined,
  end = Date.now(),
  hours = 24,
  maxHours = maxCatchUpHours,
): ReportWindow {
  const lookback = reportWindow(end, hours);
  if (!lastSuccessEnd || !Number.isFinite(lastSuccessEnd)) return lookback;
  const earliest = end - maxHours * 3_600_000;
  const start = Math.min(lookback.start, Math.max(lastSuccessEnd, earliest));
  return start < lookback.start ? { start, end } : lookback;
}

export function windowLabel(window: ReportWindow) {
  const hours = (window.end - window.start) / 3_600_000;
  return "Last " + (Number.isInteger(hours) ? hours : Math.ceil(hours)) + " hours";
}

export function timestamp(at: number, dateOnly = false) {
  const date = new Date(at).toLocaleString("en-US", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: dateOnly ? undefined : "short",
  });
  return date + (dateOnly ? " (date only)" : " IST");
}
