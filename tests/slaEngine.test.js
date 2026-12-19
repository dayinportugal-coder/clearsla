import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  SLA_STATUS,
  DEFAULT_CALENDAR,
  STARTER_TEMPLATES,
  calculateBusinessMinutes,
  extractStatusTimeline,
  evaluateSlaForIssue,
  evaluateAllSlasForIssue,
  computeComplianceSummary,
  formatDuration,
  escapeCsvCell,
  exportComplianceCsv,
} from "../src/slaEngine.js";

describe("calculateBusinessMinutes", () => {
  it("calculates minutes within a single working day", () => {
    const mins = calculateBusinessMinutes(
      "2026-12-14T10:00:00Z", // Monday
      "2026-12-14T12:30:00Z",
      DEFAULT_CALENDAR
    );
    assert.equal(mins, 150);
  });

  it("excludes overnight non-working hours across two working days", () => {
    // Mon 16:00 -> Tue 11:00 = 2h Mon (16-18) + 2h Tue (09-11) = 240 min
    const mins = calculateBusinessMinutes(
      "2026-12-14T16:00:00Z",
      "2026-12-15T11:00:00Z",
      DEFAULT_CALENDAR
    );
    assert.equal(mins, 240);
  });

  it("excludes weekends completely", () => {
    // Fri 17:00 -> Mon 10:00 = 1h Fri + 1h Mon = 120 min
    const mins = calculateBusinessMinutes(
      "2026-12-18T17:00:00Z", // Friday
      "2026-12-21T10:00:00Z", // Monday
      DEFAULT_CALENDAR
    );
    assert.equal(mins, 120);
  });

  it("excludes configured holiday dates", () => {
    const cal = {
      ...DEFAULT_CALENDAR,
      holidays: ["2026-12-15"], // Tuesday holiday
    };
    // Mon 17:00 -> Wed 10:00 = 1h Mon + 0h Tue (holiday) + 1h Wed = 120 min
    const mins = calculateBusinessMinutes(
      "2026-12-14T17:00:00Z",
      "2026-12-16T10:00:00Z",
      cal
    );
    assert.equal(mins, 120);
  });

  it("respects timezoneOffsetMinutes", () => {
    // UTC-5 (offset -300): 09:00–18:00 local is 14:00–23:00 UTC
    const cal = {
      ...DEFAULT_CALENDAR,
      timezoneOffsetMinutes: -300,
    };
    // 13:00 UTC (08:00 local) to 16:00 UTC (11:00 local) = 2h = 120 min
    const mins = calculateBusinessMinutes(
      "2026-12-14T13:00:00Z",
      "2026-12-14T16:00:00Z",
      cal
    );
    assert.equal(mins, 120);
  });

  it("returns 0 when end <= start or entirely outside business hours", () => {
    assert.equal(
      calculateBusinessMinutes("2026-12-14T12:00:00Z", "2026-12-14T10:00:00Z", DEFAULT_CALENDAR),
      0
    );
    assert.equal(
      calculateBusinessMinutes("2026-12-19T10:00:00Z", "2026-12-20T15:00:00Z", DEFAULT_CALENDAR), // Sat-Sun
      0
    );
  });
});

describe("extractStatusTimeline & evaluateSlaForIssue", () => {
  const baseRule = STARTER_TEMPLATES[0]; // First Response 4h (240m)

  it("replays changelog retroactively and excludes Waiting for Customer pause intervals", () => {
    const issue = {
      key: "SUP-101",
      fields: {
        summary: "Cannot access billing portal",
        created: "2026-12-14T09:00:00Z", // Mon 09:00
        status: { name: "Open" },
        issuetype: { name: "Task" },
        priority: { name: "High" },
        assignee: { displayName: "Ana Silva" },
      },
      changelog: {
        histories: [
          {
            created: "2026-12-14T10:00:00Z", // 60m elapsed in Open
            items: [{ field: "status", fromString: "Open", toString: "Waiting for Customer" }],
          },
          {
            created: "2026-12-14T14:00:00Z", // 240m paused
            items: [{ field: "status", fromString: "Waiting for Customer", toString: "Open" }],
          },
        ],
      },
    };

    // At Mon 15:00: 60m (09-10) + 60m (14-15) = 120m elapsed (50% of 240m -> ON_TRACK)
    const res = evaluateSlaForIssue(issue, baseRule, DEFAULT_CALENDAR, "2026-12-14T15:00:00Z");
    assert.equal(res.elapsedMinutes, 120);
    assert.equal(res.pausedMinutes, 240);
    assert.equal(res.remainingMinutes, 120);
    assert.equal(res.status, SLA_STATUS.ON_TRACK);
  });

  it("classifies AT_RISK (>=75% and <100%) and BREACHED (>=100%)", () => {
    const issue = {
      key: "SUP-102",
      fields: {
        summary: "API timeout",
        created: "2026-12-14T09:00:00Z",
        status: { name: "To Do" },
        issuetype: { name: "Bug" },
        priority: { name: "Highest" },
      },
      changelog: { histories: [] },
    };

    // 3h = 180m / 240m = 75% -> AT_RISK
    const atRisk = evaluateSlaForIssue(issue, baseRule, DEFAULT_CALENDAR, "2026-12-14T12:00:00Z");
    assert.equal(atRisk.status, SLA_STATUS.AT_RISK);
    assert.equal(atRisk.percentElapsed, 75);

    // 4h 30m = 270m / 240m = 112.5% -> BREACHED
    const breached = evaluateSlaForIssue(issue, baseRule, DEFAULT_CALENDAR, "2026-12-14T13:30:00Z");
    assert.equal(breached.status, SLA_STATUS.BREACHED);
    assert.equal(breached.remainingMinutes, -30);
  });

  it("classifies PAUSED with pauseReason when currently in a pause status", () => {
    const issue = {
      key: "SUP-103",
      fields: {
        summary: "Need logs from customer",
        created: "2026-12-14T09:00:00Z",
        status: { name: "Waiting for Customer" },
      },
      changelog: {
        histories: [
          {
            created: "2026-12-14T10:30:00Z",
            items: [{ field: "status", fromString: "Open", toString: "Waiting for Customer" }],
          },
        ],
      },
    };

    const res = evaluateSlaForIssue(issue, baseRule, DEFAULT_CALENDAR, "2026-12-14T15:00:00Z");
    assert.equal(res.status, SLA_STATUS.PAUSED);
    assert.equal(res.pauseReason, "Waiting for Customer");
    assert.equal(res.elapsedMinutes, 90);
    assert.equal(res.pausedMinutes, 270);
  });

  it("classifies MET vs BREACHED_MET when stopped", () => {
    const issueMet = {
      key: "SUP-104",
      fields: {
        summary: "Quick fix",
        created: "2026-12-14T09:00:00Z",
        status: { name: "In Progress" },
      },
      changelog: {
        histories: [
          {
            created: "2026-12-14T11:00:00Z", // 120m <= 240m -> MET
            items: [{ field: "status", fromString: "To Do", toString: "In Progress" }],
          },
        ],
      },
    };
    const r1 = evaluateSlaForIssue(issueMet, baseRule, DEFAULT_CALENDAR, "2026-12-14T17:00:00Z");
    assert.equal(r1.status, SLA_STATUS.MET);
    assert.equal(r1.elapsedMinutes, 120);

    const issueLate = {
      key: "SUP-105",
      fields: {
        summary: "Late response",
        created: "2026-12-14T09:00:00Z",
        status: { name: "In Progress" },
      },
      changelog: {
        histories: [
          {
            created: "2026-12-14T14:30:00Z", // 330m > 240m -> BREACHED_MET
            items: [{ field: "status", fromString: "To Do", toString: "In Progress" }],
          },
        ],
      },
    };
    const r2 = evaluateSlaForIssue(issueLate, baseRule, DEFAULT_CALENDAR, "2026-12-14T17:00:00Z");
    assert.equal(r2.status, SLA_STATUS.BREACHED_MET);
    assert.equal(r2.elapsedMinutes, 330);
  });

  it("filters rules by issueTypes and priorities in evaluateAllSlasForIssue", () => {
    const p1Bug = {
      key: "ENG-1",
      fields: {
        summary: "Prod outage",
        created: "2026-12-14T09:00:00Z",
        status: { name: "Open" },
        issuetype: { name: "Bug" },
        priority: { name: "Highest" },
      },
      changelog: { histories: [] },
    };
    const lowTask = {
      key: "ENG-2",
      fields: {
        summary: "Update README",
        created: "2026-12-14T09:00:00Z",
        status: { name: "Open" },
        issuetype: { name: "Task" },
        priority: { name: "Low" },
      },
      changelog: { histories: [] },
    };

    const p1Res = evaluateAllSlasForIssue(p1Bug, STARTER_TEMPLATES, { default: DEFAULT_CALENDAR }, "2026-12-14T10:00:00Z");
    assert.equal(p1Res.length, 3); // matches all 3 starter templates

    const lowRes = evaluateAllSlasForIssue(lowTask, STARTER_TEMPLATES, { default: DEFAULT_CALENDAR }, "2026-12-14T10:00:00Z");
    assert.equal(lowRes.length, 2); // excludes P1 Bug Resolution 8h
  });
});

describe("Summary, Formatting & CSV Export", () => {
  it("computes compliance summary accurately", () => {
    const summary = computeComplianceSummary([
      { status: SLA_STATUS.MET, elapsedMinutes: 60 },
      { status: SLA_STATUS.ON_TRACK, elapsedMinutes: 30 },
      { status: SLA_STATUS.AT_RISK, elapsedMinutes: 200 },
      { status: SLA_STATUS.BREACHED, elapsedMinutes: 310 },
    ]);
    assert.equal(summary.total, 4);
    assert.equal(summary.met, 1);
    assert.equal(summary.onTrack, 1);
    assert.equal(summary.atRisk, 1);
    assert.equal(summary.breached, 1);
    assert.equal(summary.compliancePercent, 75);
    assert.equal(summary.avgElapsedMinutes, 150);
  });

  it("formats durations cleanly", () => {
    assert.equal(formatDuration(135), "2h 15m");
    assert.equal(formatDuration(120), "2h");
    assert.equal(formatDuration(45), "45m");
    assert.equal(formatDuration(-30), "30m overdue");
  });

  it("escapes CSV cells and neutralizes formula injection", () => {
    assert.equal(escapeCsvCell('Hello, "World"'), '"Hello, ""World"""');
    assert.equal(escapeCsvCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
    assert.equal(escapeCsvCell("+SUM(A1:A2)"), "'+SUM(A1:A2)");

    const csv = exportComplianceCsv([
      {
        issueKey: "SUP-1",
        summary: '=HYPERLINK("http://evil.com"), "quote"',
        issueStatus: "Open",
        issueType: "Bug",
        priority: "High",
        assignee: "Ana",
        ruleName: "First Response 4h",
        status: SLA_STATUS.ON_TRACK,
        elapsedMinutes: 60,
        pausedMinutes: 0,
        targetMinutes: 240,
        remainingMinutes: 180,
        percentElapsed: 25,
        startedAt: "2026-12-14T09:00:00Z",
        stoppedAt: null,
      },
    ]);
    const lines = csv.split("\r\n");
    assert.equal(lines.length, 2);
    assert.ok(lines[0].startsWith("Issue Key,Summary,"));
    assert.ok(lines[1].includes("\"'=HYPERLINK("));
  });
});
