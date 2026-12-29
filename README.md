# Molly

At 9 AM IST or when you click **Run blueprint**, Molly asks the competitor monitor for a briefing. The model reads its attached [watchlist](artifacts/watchlist.json), chooses which sources to check, and writes a Markdown report. The Runs tab shows the model and the tools it actually called. Research uses public web pages. The Treg connection is catalog-only.

## Change the briefing

Edit `instructions` in [agent.ts](agents/molly/subagents/competitor_monitor/agent.ts) to change what the monitor looks for or how it writes. For example, ask for pricing changes only, grouped by product. Rebuild and restart any production processes after changing TypeScript. Editing the JSON watchlist takes effect on the next run.

## Quick start

Use Node 26 and pnpm 10.6.3. Blueprint runs use the [agent's model](agents/molly/subagents/competitor_monitor/agent.ts) through Eve and the AI SDK. The current model needs a local ChatGPT login. Make sure both the dashboard and scheduled service can find the signed-in Codex CLI on their PATH. Check with `codex login status` and use `codex login` if needed. Browsing saved reports works without model access.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the local address printed by Next.js. Go to **Blueprint → Competitor monitor** and click **Run blueprint**. Leave the tab open during a scan. A full watchlist scan can take a few minutes. Each run uses your ChatGPT subscription. The model receives the prompt, attached watchlist and requested source evidence. Keep secrets out of these files.

## Find a report or a run

| Page | What you can do |
| --- | --- |
| `/reports` | Browse saved reports grouped by blueprint, newest first. |
| `/reports/<id>` | Read the report, view or download its original Markdown, or select **View run**. |
| `/blueprint` | Browse available blueprints. Molly currently has one. |
| `/blueprint/competitor-monitor` | Select Competitor monitor to inspect its current watchlist, view the blueprint YAML or start a scan. |
| `/blueprint/competitor-monitor?tab=schedule` | See the daily schedule, next run in IST, local Eve status and most recent scheduled run. |
| `/blueprint/competitor-monitor?tab=runs` | Select a run, filter source checks by company, URL or HTTP status, and inspect what happened. |

Each run has a permanent link with `&run=<id>`. A successful run and its report share the same ID.

## Track follow-ups in Google Sheets and Docs

Open a report in preview mode and choose **Actionables**. Sheets holds the team’s decisions. Use one Google Doc per report for context, evidence and draft notes.

1. Open your action tracker or choose **New Sheet**. For an empty sheet, use **Copy headers** and paste into A1.
2. Optionally use **Copy report for Docs**, paste into a Google Doc and add your notes. Paste the Doc and Sheet links into Molly to reuse them in this browser.
3. Choose a finding or the entire report and write a follow-up. **Copy row** prepares a proposal with its evidence, brief and report link. Paste into column A of the next empty row. Check existing rows for the same work first.
4. Set the owner, priority and due date in Sheets. Change the status from **Proposed** to **Approved** or **Skipped**. Mark completed work **Executed** and add the outcome.

Molly stores only the links in this browser. Copying does not write to Google, trigger an agent or change a saved report. A local report link works only where that Molly instance is reachable. Use the Doc to share context with teammates.

## Schedule a blueprint

The [competitor blueprint](blueprints/competitor-monitor.yaml) starts every day at **9:00 AM IST**. Its schedule applies to all of its steps. Add this optional block alongside `steps` in any blueprint, using 24-hour local time and an IANA time zone.

```yaml
schedule:
  daily: "09:00"
  timezone: Asia/Kolkata
```

Omit `schedule` for a manual-only blueprint. Two blueprints can use the same agent at different times. Adding a second step to a blueprint keeps its single timer. The Schedule tab shows the configured time, ordered steps, local runner status and most recent scheduled run.

The [build script](scripts/schedules.ts) generates one Eve timer per scheduled blueprint. The [main agent, Molly](agents/molly/agent.ts), hosts the timers. At the scheduled time its [handler](agents/molly/run.ts) checks the latest YAML and skips deleted, disabled or rescheduled timers. The [runner](agents/molly/run.ts) executes the steps in order, passes the findings forward and saves one trace and one final report. A failed step stops the run and leaves a trace without a report.

### Run Molly locally

- On this Mac the login service `local.molly.blueprints` starts Molly at sign-in. Check it with `launchctl print gui/$(id -u)/local.molly.blueprints`.
- On a machine without the login service, run `pnpm eve:build`, then `pnpm eve:start`. Run a single copy of Molly with scheduling enabled. The dashboard and `pnpm eve:dev` alone do not fire recurring jobs.
- After changing TypeScript or a schedule, run `pnpm eve:build` and restart the scheduler when no scan is active. On this Mac use `launchctl kickstart -k gui/$(id -u)/local.molly.blueprints`. Keep the JSON watchlist available beside the blueprints.
- The dashboard can be closed. Keep the Mac awake and signed in at the scheduled time. Missed runs are not backfilled. The Schedule tab reads the YAML and checks Eve's health on port 4191. It cannot confirm whether a changed schedule has been rebuilt.

Before enabling scheduling on another host, disable the local login service. Separate machines have independent timers and SQLite databases.

## How it works

| Component | Owns | Passes on |
| --- | --- | --- |
| [Blueprint](blueprints/competitor-monitor.yaml) | Schedule and ordered tasks | The request for each agent |
| [Molly](agents/molly/agent.ts) | Eve timer and chat | A request to the same [runner](agents/molly/run.ts) used by the dashboard |
| [Competitor monitor](agents/molly/subagents/competitor_monitor/agent.ts) | Model, prompt and attachment | Tool requests, decisions about relevance and the finished Markdown |
| [Tools](agents/molly/subagents/competitor_monitor/tools) | Watchlist access, source requests and the report destination | Evidence, errors and a proposed report |
| [Store](db/runs.ts) | SQLite records | Saved Markdown, evidence links and traces |

1. The [runner](agents/molly/run.ts) creates a run and sets the reporting window. It defaults to 24 hours. After a missed day the window can reach back to the last successful run, up to seven days.
2. The [agent session](agents/molly/run.ts) loads the step's instructions and passes in its task, time window, attachment names and any handoff from the previous agent. The model can call tools repeatedly, in parallel or selectively. The loop stops on submission or after 24 turns, with a ten-minute timeout per step.
3. `read_artifact` gives the model the actual JSON. The [reader](agents/molly/artifacts.ts) accepts regular files up to 5 MiB under `artifacts/`. The monitor can read its attached file only. The agent selects up to ten listed URLs per `fetch_web` call. The tool returns page text with dates and links, or a per-page error. It limits each excerpt to 4,500 characters.
4. The prompt guides date checks, attribution, relevance, deduplication and writing. The model can make mistakes, so review the links before acting. A failed request leaves other tools available. The model should mention any coverage gaps.
5. Only the final step has `write_artifact`. Its Markdown goes into `.molly/reports.sqlite` unchanged when the step finishes successfully. Finding URLs are checked against the evidence for the named company and power the action tracker. An invalid submission can be corrected in the same run. If the agent never submits a valid artifact, the trace records a failure and no new report appears.

## Read a trace

Open **View run** from a report. Check the trigger, model, turn count and tool calls. Expand a source to see requests, redirects, time, status and cost where reported. A batch may send several requests, or none for an unlisted page. Counts refer to the sources the model requested. Older traces retain their original details. SQLite stores tool summaries and source checks. The model's private reasoning is never displayed.

## Reuse a subagent

Add a YAML file under `blueprints/` whose filename matches its name. Declare the steps in order and run `pnpm validate`. To add a specialist, create its directory under `agents/molly/subagents/` and register its model, knowledge and available tools in [Molly's registry](agents/molly/blueprints.ts). The last step publishes one report. Chat previews do not receive a report destination.

## Change the watchlist

Edit [watchlist.json](artifacts/watchlist.json). The next run reads the file without a rebuild. The monitor can read the entire artifact. The web tool accepts only addresses in `sources.web`. Other fields, including social handles, remain available as context. Set `own` to true for DevRev.

```json
[
  {
    "name": "Linear",
    "domain": "linear.app",
    "sources": { "web": ["linear.app/changelog", "linear.app/now"] }
  }
]
```

## Treg

The [Eve connection](agents/molly/subagents/competitor_monitor/connections/treg.ts) allows catalog search and lookup only. Blueprint runs have no paid research tools.

## Verify

Run `pnpm test`, `pnpm lint`, `pnpm build` and `pnpm eve:build`. Tests use local fixtures. To isolate test data set `MOLLY_DATA_DIR` to an absolute directory.

After building, run `pnpm exec eve info --agent molly` from the project root. The shipped setup has one declared subagent and one schedule. To chat with Molly, run `pnpm eve:dev` with an Eve model login. The dashboard and Eve use the same blueprint catalog and SQLite database.

| Symptom | Likely cause | Next step |
| --- | --- | --- |
| Agent failed | Expired login or model connection | Check Codex login and PATH in the process running Molly |
| No recent signals | No qualifying entries had a date inside the window | Review **Source checks** for missing dates and unavailable pages |
| HTTP error or no readable items | A site blocked requests, changed its markup or requires JavaScript | Open the source link and check the page or replace its address |

This is a loopback-only app for a trusted machine. The dashboard has no authentication.
