# Molly

Molly reports releases and updates from the last 24 hours on competitor sites and public X profiles. Click **Run blueprint** to scan every company in the local [watchlist](artifacts/watchlist.json). You get a Markdown report with links to the evidence. Its run trace shows which sources the agent read and which failed.

## Quick start

Use Node 26 and pnpm 10.6.3.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the local address printed by Next.js. Go to **Blueprint → Competitor monitor** and click **Run blueprint**. Leave the tab open during a scan. A full watchlist scan can take a few minutes. The dashboard needs no API key.

## Find a report or a run

| Page | What you can do |
| --- | --- |
| `/reports` | Browse saved reports grouped by blueprint, newest first. |
| `/reports/<id>` | Read the report, view or download its original Markdown, or select **View run**. |
| `/blueprint` | Browse available blueprints. Molly currently has one. |
| `/blueprint/competitor-monitor` | Review the agent, YAML and watchlist, or start a scan. |
| `/blueprint/competitor-monitor?tab=schedule` | See the daily schedule, next run in IST, local Eve status and most recent scheduled run. |
| `/blueprint/competitor-monitor?tab=runs` | Select a run, filter source checks by company, URL or HTTP status, and inspect what happened. |

Each run has a permanent link with `&run=<id>`. A successful run and its report share the same ID.

## Schedule a blueprint

The [competitor blueprint](blueprints/competitor-monitor.yaml) starts every day at **9:00 AM IST**. Its schedule applies to all of its steps. Add this optional block alongside `steps` in any blueprint, using 24-hour local time and an IANA time zone.

```yaml
schedule:
  daily: "09:00"
  timezone: Asia/Kolkata
```

Omit `schedule` for a manual-only blueprint. Two blueprints can use the same agent at different times. Adding a second step to a blueprint keeps its single timer. The Schedule tab shows the configured time, ordered steps, local runner status and most recent scheduled run.

The [build script](scripts/schedules.ts) generates one Eve timer per scheduled blueprint. The [main agent, Molly](agents/molly/agent.ts), hosts the timers. At the scheduled time its [handler](agents/molly/lib/schedule.ts) checks the latest YAML and skips deleted, disabled or rescheduled timers. The [runner](lib/runner.ts) executes the steps in order, passes the findings forward and saves one trace and one final report. A failed step stops the run and leaves a trace without a report.

### Run Molly locally

- On this Mac the login service `local.molly.blueprints` starts Molly at sign-in. Check it with `launchctl print gui/$(id -u)/local.molly.blueprints`.
- On a machine without the login service, run `pnpm eve:build`, then `pnpm eve:start`. Run a single copy of Molly with scheduling enabled. The dashboard and `pnpm eve:dev` alone do not fire recurring jobs.
- After adding or changing a schedule or agent code, run `pnpm eve:build` and restart the scheduler when no scan is active. On this Mac use `launchctl kickstart -k gui/$(id -u)/local.molly.blueprints`. Edits to the watchlist or the order of existing steps take effect at the next run.
- The dashboard can be closed. Keep the Mac awake and signed in at the scheduled time. Missed runs are not backfilled. The Schedule tab reads the YAML and checks Eve's health on port 4191. It cannot confirm whether a changed schedule has been rebuilt.

Before enabling scheduling on another host, disable the local login service. Separate machines have independent timers and SQLite databases.

## Read a trace

Open **View run** from a report. The first entry shows whether the scheduler, dashboard, a direct invocation or Eve’s `generate_report` started the blueprint. Expand the run to see the agent’s `read_watchlist` call, the local file it read, the time it took and the counts of companies, pages and profiles. The monitor uses Node's HTTP client to fetch each public page, including X profiles.

Expand a source to see its GET requests, redirects, response codes, timings and downloaded HTML size. A redirect adds a request. A shared page has one request chain and separate outcomes for each company. An HTTP 200 can still produce a parsing error or zero qualifying entries. **Extract**, **Filter** and **Result** show how the HTML became report entries.

Molly saves these checks after each agent step in the local SQLite database. The HTTP log omits query strings, headers and response bodies. Earlier runs show only the results and timings they recorded.

## Main agent and subagents

| Component | Owns | Passes on |
| --- | --- | --- |
| [Watchlist](artifacts/watchlist.json) | Companies, public pages and X handles | The complete list of sources |
| [Blueprint](blueprints/competitor-monitor.yaml) | Optional daily schedule, ordered agent names, tasks and options | A validated plan |
| [Molly](agents/molly/agent.ts) | Chat, blueprint timers and the [generate_report tool](agents/molly/tools/generate_report.ts) | A blueprint run or a question for a subagent |
| [Runner](lib/runner.ts) | Calls each step’s registered subagent in order | Findings for the next step, then one final report |
| [Competitor monitor](agents/molly/subagents/competitor_monitor/lib/monitor.ts) | Fetches pages, extracts evidence and compares snapshots | Company and source findings |
| [Store](lib/store.ts) | Run traces, snapshots and Markdown in SQLite | Run history and saved reports |

Molly is the only top-level Eve agent. Its [competitor_monitor subagent](agents/molly/subagents/competitor_monitor/agent.ts) owns the watchlist and source checks. In chat, Molly can delegate a watchlist question or an unsaved preview to this subagent. The [scan_sources tool](agents/molly/subagents/competitor_monitor/tools/scan_sources.ts) returns findings without starting a new blueprint.

For a saved report, Molly’s tool, the dashboard and the timer all use the same runner. Each step calls the subagent’s TypeScript implementation directly. The scheduled and dashboard paths need no model login. Only Molly hosts channels and schedules.

## How it works

1. At 9 AM IST Eve starts the competitor blueprint. You can also click **Run blueprint** at any time. Both paths use the [loader](lib/blueprint.ts) to validate the YAML against the [subagent registry](agents/molly/lib/subagents.ts) and pass the plan to the same runner.
2. The runner fixes the 24-hour window at the start of the run. The subagent calls [read_watchlist](agents/molly/subagents/competitor_monitor/tools/read_watchlist.ts) once. The tool reads and validates the local JSON file. A missing or invalid artifact stops the run before any HTTP requests and leaves a failed tool call in **Runs**.
3. The [reader](agents/molly/subagents/competitor_monitor/lib/web.ts) checks public addresses on each request and redirect. The [extractor](agents/molly/subagents/competitor_monitor/lib/extract.ts) looks for headings, article links, pricing and posts by the specified X author. It sees only HTML available without login or client-side JavaScript.
4. The monitor uses each item’s publication or update time. It filters out old, future and undated items before choosing the most recent entries. **Runs → Source checks** shows skipped items and page errors. A page can be readable and have zero recent updates.
5. The runner records each step's duration and signal count. After the final step it saves the report and Markdown together in `.molly/reports.sqlite`. If a step throws, the runner stops and records the failure in **Runs**.

## What counts as recent

The [monitor blueprint](blueprints/competitor-monitor.yaml) sets `lookbackHours` to 24. A run started at 1 PM IST includes entries from 1 PM IST yesterday through 1 PM IST today. Overlapping runs can contain the same release while it is still in the window. Earlier reports stay unchanged.

- Molly reads timestamps on the entry itself, including time zone offsets. For X it also checks the creation time encoded in the post ID.
- On X, Molly looks for announcement wording such as “introducing” or “now available” and skips common recaps and previews. This keyword check can miss announcements or include unrelated posts.
- If a source provides only a date, Molly uses the start of the day in IST as the earliest possible publication time and labels the entry **date only**. With a 24-hour window this includes today’s entries and leaves out yesterday’s entries with no time.
- A newly discovered heading or an undated price is insufficient evidence of a recent change. Missing timestamps and inaccessible pages can leave gaps in coverage.

## Reuse a subagent

Add a YAML file under `blueprints/` whose filename matches its `name`. Reuse `competitor_monitor` and change the step's `options.signalsPerPage` to adjust the sample size. Run `pnpm validate` to check every blueprint. The UI lists the new blueprint automatically.

To add a specialist, create `agents/molly/subagents/<name>/agent.ts` with a description and model, add its instructions and tools, then register its options schema and `run` function in [Molly’s registry](agents/molly/lib/subagents.ts). Use the same name in the blueprint’s `agent` field. Steps receive the task, time window, options, earlier reports and the previous step's findings. Each returns the company findings to pass forward. This first version runs sequentially and supports one Markdown report per run.

The default scan samples up to three items per page and two per X profile. Signals are observations from the linked sources. Check the linked source before relying on a price, date or announcement.

## Change the watchlist

Edit [watchlist.json](artifacts/watchlist.json). The next run reads the changed file without a rebuild. Give each entry a unique `name` and at least one public page or X handle. Use page addresses without a scheme and handles without `@`. Both `pages` and `x` are arrays. Shared news sites use company-specific text filters in [extract.ts](agents/molly/subagents/competitor_monitor/lib/extract.ts). Add a filter when adding a general news source. DevRev uses `own: true` to label its results as **Own moves**.

## Verify

Run `pnpm test`, `pnpm lint`, `pnpm build` and `pnpm eve:build`. Tests use local fixtures. To isolate test data set `MOLLY_DATA_DIR` to an absolute directory.

After building, run `pnpm exec eve info --agent molly` from the project root. The shipped setup has one declared subagent and one schedule. To chat with Molly, run `pnpm eve:dev` with an Eve model login. The dashboard and Eve use the same blueprint catalog and SQLite database.

| Symptom | Likely cause | Next step |
| --- | --- | --- |
| No recent signals | No qualifying entries had a date inside the window | Review **Source checks** for missing dates and unavailable pages |
| HTTP error or no readable items | A site blocked requests, changed its markup or requires JavaScript | Open the source link and check the page or replace its address |
| X scan takes time | Molly reads profiles one at a time | Leave the tab open until the report appears |

This is a loopback-only app for a trusted machine. The dashboard has no authentication.
