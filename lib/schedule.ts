import { Cron } from "croner";
import { z } from "zod";

export const scheduleSchema = z.strictObject({
  daily: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm in 24-hour time"),
  timezone: z.string().refine((timeZone) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone });
      return !timeZone.startsWith("+") && !timeZone.startsWith("-");
    } catch {
      return false;
    }
  }, "Use an IANA time zone such as Asia/Kolkata"),
});

export type BlueprintSchedule = z.infer<typeof scheduleSchema>;

export function dailyCron({ daily }: BlueprintSchedule) {
  const [hour, minute] = daily.split(":").map(Number);
  return `${minute} ${hour} * * *`;
}

export function scheduleLabel({ daily, timezone }: BlueprintSchedule) {
  const [hour, minute] = daily.split(":");
  const zone = timezone === "Asia/Kolkata" ? "IST" : timezone;
  return `Daily at ${Number(hour) % 12 || 12}:${minute} ${Number(hour) < 12 ? "AM" : "PM"} ${zone}`;
}

export function nextRun(schedule: BlueprintSchedule, now: number) {
  // Compute a time for the dashboard only. Eve owns the actual timer.
  const cron = new Cron(dailyCron(schedule), { timezone: schedule.timezone, paused: true });
  return cron.nextRun(new Date(now))!.getTime();
}
