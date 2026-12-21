export type ReportWindow = { start: number; end: number };

export function reportWindow(end = Date.now(), hours = 24): ReportWindow {
  return { start: end - hours * 3_600_000, end };
}

export function windowLabel(window: ReportWindow) {
  return "Last " + (window.end - window.start) / 3_600_000 + " hours";
}

export function timestamp(at: number, dateOnly = false) {
  const date = new Date(at).toLocaleString("en-US", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: dateOnly ? undefined : "short",
  });
  return date + (dateOnly ? " (date only)" : " IST");
}
