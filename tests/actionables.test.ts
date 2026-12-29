import assert from "node:assert/strict";
import test from "node:test";
import { googleLink, proposedRow, reportFindings, sheetHeaders } from "../app/reports/[slug]/tracker";
import type { Report } from "../agents/molly/reports";

const doc = "https://docs.google.com/document/d/test-01/edit";
const sheet = "https://docs.google.com/spreadsheets/u/1/d/test_02/edit#gid=42";
const report = "http://127.0.0.1:3000/reports/test";
const finding = { company: "Glean", title: "Search update", url: "https://example.org/post" };

test("the tracker gets a proposal with the selected evidence, leaving decisions to the sheet", () => {
  const cells = proposedRow("Review search", finding, doc, report).split("\t");
  assert.deepEqual(Object.fromEntries(sheetHeaders.map((key, i) => [key, cells[i]])), {
    Actionable: "Review search",
    Status: "Proposed",
    Owner: "",
    Priority: "",
    "Due date": "",
    Company: "Glean",
    Source: finding.url,
    Brief: doc,
    "Molly report": report,
    Outcome: "",
  });
  assert.deepEqual(proposedRow("Review gaps", undefined, "", report).split("\t"), [
    "Review gaps",
    "Proposed",
    "",
    "",
    "",
    "",
    "",
    "",
    report,
    "",
  ]);
});

test("pasting stays in one row and never treats text as a spreadsheet formula", () => {
  const unsafe = { ...finding, company: "\t=UPPER(A1)", url: "javascript:alert(1)" };
  const text = proposedRow(" +2\r\nextra\tcell", unsafe, "", report);
  assert.doesNotMatch(text, /[\r\n]/);
  const cells = text.split("\t");
  assert.equal(cells.length, sheetHeaders.length);
  assert.equal(cells[0], "'+2 extra cell");
  assert.equal(cells[5], "'=UPPER(A1)");
  assert.equal(cells[6], "");
});

test("only matching Google file links can be opened", () => {
  assert.equal(googleLink(sheet, "spreadsheets"), sheet);
  assert.equal(googleLink(doc, "document"), doc);
  for (const value of [
    sheet,
    "",
    "https://docs.google.com.evil.test/document/d/test",
    "javascript:alert(1)",
  ]) {
    assert.equal(googleLink(value, "document"), "");
  }
});

test("the picker matches the saved report's signals for both current and legacy scans", () => {
  const item = { title: finding.title, url: finding.url, changed: false };
  const snapshot: Report = {
    id: "test",
    version: 1,
    at: 1,
    companies: [
      {
        name: finding.company,
        own: false,
        sources: [{ site: "example.org", baseline: true, items: [item] }],
      },
    ],
  };
  assert.deepEqual(reportFindings(), []);
  assert.deepEqual(reportFindings(snapshot), []);
  assert.deepEqual(reportFindings({ ...snapshot, window: { start: 0, end: 1 } }), [finding]);
});
