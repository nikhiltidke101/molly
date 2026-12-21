import { z } from "zod";
import { timestamp, type ReportWindow } from "../../../../../lib/window";
import type { Observation } from "./extract";

const isoTime = z.iso.datetime({ offset: true });
const isoDay = z.iso.date();

// X often displays only a relative age. A full post ID encodes its creation time.
export function postTime(id: string) {
  if (!/^\d{18,19}$/.test(id)) return;
  const created = Number(BigInt(id) >> BigInt(22)) + 1288834974657;
  return new Date(created).toISOString();
}

function publicationTime(raw: string | undefined, end: number) {
  if (!raw) return;
  const value = raw.trim().replace(/(\d)(20\d{2})$/, "$1, $2");
  const relative = value.match(/^(\d+)\s*(s|sec(?:ond)?s?|m|min(?:ute)?s?|h|hours?|hrs?)(?: ago)?$/i);
  if (relative) {
    const unit = relative[2][0].toLowerCase();
    const ms = unit === "h" ? 3_600_000 : unit === "m" ? 60_000 : 1000;
    return {
      at: end - Number(relative[1]) * ms,
      label: value + (value.endsWith("ago") ? "" : " before scan"),
    };
  }

  // Keep offsets and seconds intact until after the cutoff check.
  if (isoTime.safeParse(value).success) {
    const at = Date.parse(value);
    if (Number.isFinite(at)) return { at };
    return;
  }

  // Use the earliest possible time on a calendar day in Molly's reporting zone.
  // Never display that lower bound as a known publication time.
  let day = value;
  const long = value.match(/^([a-z]{3,9})\s+(\d{1,2}),?\s+(20\d{2})$/i);
  if (long) {
    const month =
      ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(
        long[1].slice(0, 3).toLowerCase(),
      ) + 1;
    day = long[3] + "-" + String(month).padStart(2, "0") + "-" + long[2].padStart(2, "0");
  }
  if (!isoDay.safeParse(day).success) return;
  const at = Date.parse(day + "T00:00:00+05:30");
  return { at, dateOnly: true };
}

// A recent post can be personal commentary or a recap of a much older launch.
function isAnnouncement(text: string) {
  if (/\b(?:days?|weeks?|months?|years?) ago\b/i.test(text)) return false;
  if (/\b(?:(?:last|past|this) (?:week|month|year)|year in review|recap)\b/i.test(text)) return false;
  if (/\b(?:coming soon|tomorrow|next (?:week|month|year)|will launch)\b/i.test(text)) return false;
  return (
    /\b(?:launch(?:ed|ing|es)?|releas(?:e[ds]?|ing)|introduc(?:e[ds]?|ing)|announc(?:e[ds]?|ement|ing))\b/i.test(
      text,
    ) ||
    /\b(?:roll(?:ed|s|ing)? out|ship(?:ped|ping|s)|unveil(?:ed|s|ing)?|update[ds]?|raised|acquired)\b/i.test(
      text,
    ) ||
    /\b(?:can now|now (?:available|supports?|has|offers?|live|includes?|embedded|in beta|generally available))\b/i.test(
      text,
    ) ||
    /\b(?:is here|new (?:features?|integration|version)|support for)\b|^new:/i.test(text)
  );
}

export function recentUpdates(
  candidates: Observation[],
  window: ReportWindow,
  limit: number,
  social = false,
) {
  const skipped = { undated: 0, outside: 0, unrelated: 0 };
  const recent = candidates.flatMap((item) => {
    const time = publicationTime(item.date, window.end);
    if (!time) {
      skipped.undated++;
      return [];
    }
    if (time.at < window.start || time.at > window.end) {
      skipped.outside++;
      return [];
    }
    if (social && !isAnnouncement(item.title)) {
      skipped.unrelated++;
      return [];
    }
    return [{ ...item, time }];
  });
  recent.sort((a, b) => b.time.at - a.time.at);
  const items: Observation[] = [];
  for (const { title: text, time, url } of recent) {
    const title = text.length > 155 ? text.slice(0, 152).replace(/\s+\S*$/, "") + "…" : text;
    if (items.some((other) => other.title === title)) continue;
    items.push({ title, url, date: time.label ?? timestamp(time.at, time.dateOnly), at: time.at });
    if (items.length === limit) break;
  }
  return { items, skipped };
}
