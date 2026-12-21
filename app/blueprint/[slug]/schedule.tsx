import Link from "next/link";
import { cache } from "react";
import { ArrowUpRight, CalendarClock, Clock3, Monitor } from "lucide-react";
import type { Blueprint } from "@/lib/blueprint";
import { nextRun, scheduleLabel, type BlueprintSchedule } from "@/lib/schedule";
import type { Run } from "@/lib/store";
import { dateTime, runUrl } from "../../format";
import { NextRun } from "./next-run";

async function runnerReady() {
  try {
    const response = await fetch("http://127.0.0.1:4191/eve/v1/health", {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(1200),
    });
    if (!response.ok) return false;
    const health = await response.json();
    return health.ok === true && health.status === "ready";
  } catch {
    return false;
  }
}

const scheduleStatus = cache(async (schedule: BlueprintSchedule) => ({
  online: await runnerReady(),
  next: nextRun(schedule, Date.now()),
}));

export async function Schedule({
  schedule,
  steps,
  last,
}: {
  schedule: BlueprintSchedule;
  steps: Blueprint["steps"];
  last?: Run;
}) {
  const { online, next } = await scheduleStatus(schedule);
  return (
    <section className="panel schedule" aria-label="Blueprint schedule">
      <div className="row schedule-heading">
        <div>
          <span className="file-icon">
            <CalendarClock />
          </span>
          <h2>{scheduleLabel(schedule)}</h2>
        </div>
        <span className="badge complete">Enabled</span>
      </div>
      <dl>
        <div>
          <dt>Next run</dt>
          <dd>
            <NextRun at={next} timezone={schedule.timezone} />
          </dd>
        </div>
        <div>
          <dt>Time zone</dt>
          <dd>{schedule.timezone}</dd>
        </div>
        <div>
          <dt>Last scheduled run</dt>
          <dd>
            {last ? (
              <Link href={runUrl(last.blueprint, last.id)}>
                {dateTime(last.at, schedule.timezone)} <ArrowUpRight />
              </Link>
            ) : (
              "No scheduled runs yet"
            )}
          </dd>
        </div>
      </dl>
      <div className="schedule-runner">
        <div className="row">
          <strong>
            <Monitor /> Local Eve runner
          </strong>
          <span className={"badge " + (online ? "complete" : "partial")}>
            {online ? "Online" : "Unreachable"}
          </span>
        </div>
        <p>
          {online
            ? "Keep this Mac awake and signed in at the scheduled time. The dashboard can be closed."
            : "Molly couldn’t reach the local runner. Check that Eve is running before the next scheduled time."}
        </p>
      </div>
      <small>
        <Clock3 /> {steps.map((step) => step.agent).join(" → ")} → <Link href="/reports">Report</Link>
      </small>
    </section>
  );
}
