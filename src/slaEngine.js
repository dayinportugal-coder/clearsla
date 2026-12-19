/**
 * ClearSLA — Deterministic Business-Hours SLA Engine
 * Zero external dependencies. 100% Runs on Atlassian Forge.
 */

export const SLA_STATUS = Object.freeze({
  ON_TRACK: "ON_TRACK",
  AT_RISK: "AT_RISK",
  BREACHED: "BREACHED",
  PAUSED: "PAUSED",
  MET: "MET",
  BREACHED_MET: "BREACHED_MET",
  NOT_STARTED: "NOT_STARTED",
});

export const DEFAULT_CALENDAR = Object.freeze({
  id: "default",
  name: "Standard Business Hours (Mon–Fri, 09:00–18:00 UTC)",
  workdays: [1, 2, 3, 4, 5], // 0=Sun, 1=Mon, ..., 6=Sat
  startHour: 9,
  startMinute: 0,
  endHour: 18,
  endMinute: 0,
  timezoneOffsetMinutes: 0, // e.g., -300 for UTC-5, +60 for UTC+1
  holidays: [], // Array of "YYYY-MM-DD" strings in the calendar's local timezone
});

export const STARTER_TEMPLATES = Object.freeze([
  {
    id: "tpl-first-response-4h",
    name: "First Response 4h",
    description: "Respond to newly created issues within 4 business hours.",
    targetMinutes: 240,
    startStatuses: ["To Do", "Open", "New", "Backlog", "Waiting for Support"],
    pauseStatuses: ["Waiting for Customer", "On Hold", "Pending"],
    stopStatuses: ["In Progress", "Done", "Resolved", "Closed"],
    issueTypes: [],
    priorities: [],
    calendarId: "default",
    enabled: true,
  },
  {
    id: "tpl-p1-bug-8h",
    name: "P1 Bug Resolution 8h",
    description: "Resolve Highest/High priority Bugs and Incidents within 8 business hours.",
    targetMinutes: 480,
    startStatuses: ["To Do", "Open", "New", "In Progress", "Reopened"],
    pauseStatuses: ["Waiting for Customer", "On Hold"],
    stopStatuses: ["Done", "Resolved", "Closed"],
    issueTypes: ["Bug", "Incident"],
    priorities: ["Highest", "High", "Critical", "P1"],
    calendarId: "default",
    enabled: true,
  },
  {
    id: "tpl-standard-resolution-3d",
    name: "Standard Resolution 3d",
    description: "Resolve standard issues within 3 business days (27 business hours).",
    targetMinutes: 1620,
    startStatuses: ["To Do", "Open", "New", "In Progress", "Reopened"],
    pauseStatuses: ["Waiting for Customer", "On Hold", "Blocked"],
    stopStatuses: ["Done", "Resolved", "Closed"],
    issueTypes: [],
    priorities: [],
    calendarId: "default",
    enabled: true,
  },
]);

function normalizeList(items) {
  if (!Array.isArray(items)) return [];
  return items
    .map((s) => String(s || "").trim().toLowerCase())
    .filter(Boolean);
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatUtcDateKey(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/**
 * Calculates elapsed business minutes between startIso and endIso under the given calendar.
 * Uses shifted-UTC day iteration for deterministic, DST-free, timezone-offset accurate math.
 */
export function calculateBusinessMinutes(startIso, endIso, calendar = DEFAULT_CALENDAR) {
  const startMs = typeof startIso === "number" ? startIso : Date.parse(startIso);
  const endMs = typeof endIso === "number" ? endIso : Date.parse(endIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return 0;
  }

  const cal = { ...DEFAULT_CALENDAR, ...(calendar || {}) };
  const offsetMs = (Number(cal.timezoneOffsetMinutes) || 0) * 60_000;
  const workdays = new Set(Array.isArray(cal.workdays) && cal.workdays.length > 0 ? cal.workdays : [1, 2, 3, 4, 5]);
  const holidays = new Set(Array.isArray(cal.holidays) ? cal.holidays.map((h) => String(h).trim()) : []);

  const dayStartMin = (Number(cal.startHour) || 0) * 60 + (Number(cal.startMinute) || 0);
  const dayEndMin = (Number(cal.endHour) || 0) * 60 + (Number(cal.endMinute) || 0);
  if (dayEndMin <= dayStartMin) {
    return 0;
  }

  // Shift both timestamps into calendar-local coordinates so UTC methods represent local wall time
  const localStart = startMs + offsetMs;
  const localEnd = endMs + offsetMs;

  const MS_PER_DAY = 86_400_000;
  const startDayFloor = Math.floor(localStart / MS_PER_DAY) * MS_PER_DAY;
  const endDayFloor = Math.floor(localEnd / MS_PER_DAY) * MS_PER_DAY;

  let totalMs = 0;

  for (let dayMs = startDayFloor; dayMs <= endDayFloor; dayMs += MS_PER_DAY) {
    const dayDate = new Date(dayMs);
    const weekday = dayDate.getUTCDay();
    if (!workdays.has(weekday)) continue;

    const dateKey = formatUtcDateKey(dayMs);
    if (holidays.has(dateKey)) continue;

    const winStart = dayMs + dayStartMin * 60_000;
    const winEnd = dayMs + dayEndMin * 60_000;

    const overlapStart = Math.max(localStart, winStart);
    const overlapEnd = Math.min(localEnd, winEnd);
    if (overlapEnd > overlapStart) {
      totalMs += overlapEnd - overlapStart;
    }
  }

  return Math.round((totalMs / 60_000) * 100) / 100;
}

/**
 * Reconstructs the chronological status timeline of a Jira issue from its changelog.
 * Returns an array of { status, fromIso, toIso }.
 */
export function extractStatusTimeline(issue, nowIso = new Date().toISOString()) {
  const createdIso = issue?.fields?.created || nowIso;
  const currentStatus = issue?.fields?.status?.name || "Unknown";

  const histories = Array.isArray(issue?.changelog?.histories)
    ? [...issue.changelog.histories]
    : [];

  // Extract all status transition events sorted chronologically
  const statusEvents = [];
  for (const h of histories) {
    if (!h || !Array.isArray(h.items)) continue;
    for (const item of h.items) {
      if (item && (item.field === "status" || item.fieldId === "status")) {
        statusEvents.push({
          at: h.created,
          from: item.fromString || null,
          to: item.toString || null,
        });
      }
    }
  }

  statusEvents.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  if (statusEvents.length === 0) {
    return [
      {
        status: currentStatus,
        fromIso: createdIso,
        toIso: nowIso,
      },
    ];
  }

  const intervals = [];
  let cursorIso = createdIso;
  let activeStatus = statusEvents[0].from || currentStatus;

  for (const ev of statusEvents) {
    if (Date.parse(ev.at) > Date.parse(cursorIso)) {
      intervals.push({
        status: activeStatus,
        fromIso: cursorIso,
        toIso: ev.at,
      });
    }
    activeStatus = ev.to || activeStatus;
    cursorIso = ev.at;
  }

  // Final ongoing interval up to nowIso
  if (Date.parse(nowIso) >= Date.parse(cursorIso)) {
    intervals.push({
      status: activeStatus || currentStatus,
      fromIso: cursorIso,
      toIso: nowIso,
    });
  }

  return intervals;
}

/**
 * Checks whether an SLA rule applies to a given Jira issue based on issueTypes and priorities.
 */
export function ruleMatchesIssue(issue, rule) {
  if (!rule || rule.enabled === false) return false;

  const issueTypes = normalizeList(rule.issueTypes);
  if (issueTypes.length > 0) {
    const issueType = String(issue?.fields?.issuetype?.name || "").trim().toLowerCase();
    if (!issueTypes.includes(issueType)) return false;
  }

  const priorities = normalizeList(rule.priorities);
  if (priorities.length > 0) {
    const priority = String(issue?.fields?.priority?.name || "").trim().toLowerCase();
    if (!priorities.includes(priority)) return false;
  }

  return true;
}

/**
 * Evaluates a single SLA rule against a Jira issue using deterministic changelog replay.
 */
export function evaluateSlaForIssue(issue, rule, calendar = DEFAULT_CALENDAR, nowIso = new Date().toISOString()) {
  const startStatuses = new Set(normalizeList(rule.startStatuses));
  const pauseStatuses = new Set(normalizeList(rule.pauseStatuses));
  const stopStatuses = new Set(normalizeList(rule.stopStatuses));
  const targetMinutes = Math.max(1, Number(rule.targetMinutes) || 60);

  const timeline = extractStatusTimeline(issue, nowIso);

  let started = false;
  let stopped = false;
  let startedAt = null;
  let stoppedAt = null;
  let elapsedMinutes = 0;
  let pausedMinutes = 0;
  let currentlyPaused = false;
  let pauseReason = null;

  for (let i = 0; i < timeline.length; i++) {
    const seg = timeline[i];
    const normStatus = String(seg.status || "").trim().toLowerCase();
    const isLast = i === timeline.length - 1;

    if (!started) {
      if (startStatuses.size === 0 || startStatuses.has(normStatus)) {
        started = true;
        startedAt = seg.fromIso;
      } else {
        continue;
      }
    }

    if (stopped) {
      // Allow re-opening if it leaves stop status and enters start status again?
      // Standard deterministic SLA: once stop status is reached, SLA is completed.
      break;
    }

    if (stopStatuses.has(normStatus)) {
      stopped = true;
      stoppedAt = seg.fromIso;
      currentlyPaused = false;
      pauseReason = null;
      break;
    }

    const segBusinessMins = calculateBusinessMinutes(seg.fromIso, seg.toIso, calendar);

    if (pauseStatuses.has(normStatus)) {
      pausedMinutes += segBusinessMins;
      if (isLast) {
        currentlyPaused = true;
        pauseReason = seg.status;
      }
    } else {
      elapsedMinutes += segBusinessMins;
      if (isLast) {
        currentlyPaused = false;
        pauseReason = null;
      }
    }
  }

  elapsedMinutes = Math.round(elapsedMinutes * 100) / 100;
  pausedMinutes = Math.round(pausedMinutes * 100) / 100;
  const remainingMinutes = Math.round((targetMinutes - elapsedMinutes) * 100) / 100;
  const percentElapsed = Math.round((elapsedMinutes / targetMinutes) * 1000) / 10;

  let status;
  if (!started) {
    status = SLA_STATUS.NOT_STARTED;
  } else if (stopped) {
    status = elapsedMinutes <= targetMinutes ? SLA_STATUS.MET : SLA_STATUS.BREACHED_MET;
  } else if (currentlyPaused) {
    status = SLA_STATUS.PAUSED;
  } else if (percentElapsed >= 100) {
    status = SLA_STATUS.BREACHED;
  } else if (percentElapsed >= 75) {
    status = SLA_STATUS.AT_RISK;
  } else {
    status = SLA_STATUS.ON_TRACK;
  }

  return {
    issueKey: issue?.key || "",
    summary: issue?.fields?.summary || "",
    issueStatus: issue?.fields?.status?.name || "",
    issueType: issue?.fields?.issuetype?.name || "",
    priority: issue?.fields?.priority?.name || "",
    assignee: issue?.fields?.assignee?.displayName || "Unassigned",
    ruleId: rule.id,
    ruleName: rule.name,
    status,
    elapsedMinutes,
    pausedMinutes,
    targetMinutes,
    remainingMinutes,
    percentElapsed,
    startedAt,
    stoppedAt,
    pauseReason,
  };
}

/**
 * Evaluates all matching SLA rules for a Jira issue.
 */
export function evaluateAllSlasForIssue(issue, rules = [], calendarsById = {}, nowIso = new Date().toISOString()) {
  const results = [];
  for (const rule of rules) {
    if (!ruleMatchesIssue(issue, rule)) continue;
    const cal = calendarsById[rule.calendarId] || calendarsById.default || DEFAULT_CALENDAR;
    results.push(evaluateSlaForIssue(issue, rule, cal, nowIso));
  }
  return results;
}

/**
 * Computes aggregate compliance KPIs across an array of SLA evaluations.
 */
export function computeComplianceSummary(evaluations = []) {
  const summary = {
    total: 0,
    met: 0,
    breachedMet: 0,
    onTrack: 0,
    atRisk: 0,
    breached: 0,
    paused: 0,
    notStarted: 0,
    compliancePercent: 100,
    avgElapsedMinutes: 0,
  };

  let elapsedSum = 0;
  let countedForElapsed = 0;

  for (const ev of evaluations) {
    summary.total += 1;
    switch (ev.status) {
      case SLA_STATUS.MET:
        summary.met += 1;
        break;
      case SLA_STATUS.BREACHED_MET:
        summary.breachedMet += 1;
        break;
      case SLA_STATUS.ON_TRACK:
        summary.onTrack += 1;
        break;
      case SLA_STATUS.AT_RISK:
        summary.atRisk += 1;
        break;
      case SLA_STATUS.BREACHED:
        summary.breached += 1;
        break;
      case SLA_STATUS.PAUSED:
        summary.paused += 1;
        break;
      default:
        summary.notStarted += 1;
        break;
    }
    if (ev.status !== SLA_STATUS.NOT_STARTED) {
      elapsedSum += Number(ev.elapsedMinutes) || 0;
      countedForElapsed += 1;
    }
  }

  const evaluatedCount = summary.total - summary.notStarted;
  const breachedTotal = summary.breached + summary.breachedMet;
  summary.compliancePercent =
    evaluatedCount > 0
      ? Math.round(((evaluatedCount - breachedTotal) / evaluatedCount) * 1000) / 10
      : 100;
  summary.avgElapsedMinutes =
    countedForElapsed > 0 ? Math.round((elapsedSum / countedForElapsed) * 10) / 10 : 0;

  return summary;
}

/**
 * Formats minutes into a crisp human-readable business duration (e.g., "2h 15m", "45m overdue").
 */
export function formatDuration(minutes) {
  const n = Math.round(Number(minutes) || 0);
  const abs = Math.abs(n);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;

  let text;
  if (hours > 0 && mins > 0) {
    text = `${hours}h ${mins}m`;
  } else if (hours > 0) {
    text = `${hours}h`;
  } else {
    text = `${mins}m`;
  }

  return n < 0 ? `${text} overdue` : text;
}

/**
 * Escapes a CSV cell per RFC 4180 and neutralizes spreadsheet formula injection.
 */
export function escapeCsvCell(value) {
  let str = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports SLA evaluation rows to an RFC 4180 CSV string.
 */
export function exportComplianceCsv(evaluations = []) {
  const headers = [
    "Issue Key",
    "Summary",
    "Issue Status",
    "Issue Type",
    "Priority",
    "Assignee",
    "SLA Rule",
    "SLA Status",
    "Elapsed (min)",
    "Paused (min)",
    "Target (min)",
    "Remaining (min)",
    "% Elapsed",
    "Started At",
    "Stopped At",
  ];

  const lines = [headers.map(escapeCsvCell).join(",")];

  for (const ev of evaluations) {
    const row = [
      ev.issueKey,
      ev.summary,
      ev.issueStatus,
      ev.issueType,
      ev.priority,
      ev.assignee,
      ev.ruleName,
      ev.status,
      ev.elapsedMinutes,
      ev.pausedMinutes,
      ev.targetMinutes,
      ev.remainingMinutes,
      ev.percentElapsed,
      ev.startedAt || "",
      ev.stoppedAt || "",
    ];
    lines.push(row.map(escapeCsvCell).join(","));
  }

  return lines.join("\r\n");
}
