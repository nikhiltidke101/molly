import { io } from "next/cache";
import Link from "next/link";
import { ArrowRight, CalendarClock, History, Radio } from "lucide-react";
import { blueprints } from "@/lib/blueprint";
import { scheduleLabel } from "@/lib/schedule";
import { runs } from "@/lib/store";
import { blueprintName, dateTime, runUrl } from "../format";

export const metadata = { title: "Blueprints" };

export default async function Blueprints() {
  await io();
  const byBlueprint = Map.groupBy(runs(), (run) => run.blueprint);
  return (
    <>
      <div className="row heading top">
        <h1>Blueprints</h1>
      </div>
      {blueprints().map(({ plan }) => {
        const history = byBlueprint.get(plan.name) ?? [];
        const href = "/blueprint/" + plan.name;
        return (
          <section className="feature" key={plan.name}>
            <div className="illustration" aria-hidden="true" />
            <div className="feature-content">
              <div className="eyebrow">
                <Radio /> {plan.steps.map((step) => step.agent).join(" → ")} · v{plan.version}
              </div>
              <h2>
                <Link href={href}>{blueprintName(plan.name)}</Link>
              </h2>
              <p>{plan.steps.map((step) => step.task).join(" ")}</p>
              <div className="actions">
                <Link className="button primary" href={href}>
                  View blueprint <ArrowRight />
                </Link>
                <Link className="button" href={runUrl(plan.name)}>
                  <History /> {history.length} {history.length === 1 ? "run" : "runs"}
                </Link>
              </div>
              <div className="feature-meta">
                {plan.schedule && (
                  <Link href={href + "?tab=schedule"}>
                    <CalendarClock /> {scheduleLabel(plan.schedule)}
                  </Link>
                )}
                {history[0] && <small>Last run · {dateTime(history[0].at)}</small>}
              </div>
            </div>
          </section>
        );
      })}
    </>
  );
}
