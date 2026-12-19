import { kvs } from "@forge/kvs";
import { DEFAULT_CALENDAR, STARTER_TEMPLATES } from "./slaEngine.js";

const KEY_CALENDARS = "clearsla:calendars";
const KEY_PROJECT_KEYS = "clearsla:project-keys";
const projectConfigKey = (projectKey) => `clearsla:project:${String(projectKey).toUpperCase()}`;
const alertDedupKey = (issueKey, ruleId) => `clearsla:alert:${issueKey}:${ruleId}`;

export async function getCalendars() {
  const stored = await kvs.get(KEY_CALENDARS);
  if (Array.isArray(stored) && stored.length > 0) {
    return stored;
  }
  const initial = [{ ...DEFAULT_CALENDAR }];
  await kvs.set(KEY_CALENDARS, initial);
  return initial;
}

export async function saveCalendar(calendar) {
  const calendars = await getCalendars();
  const normalized = {
    ...DEFAULT_CALENDAR,
    ...calendar,
    id: calendar.id || `cal-${Date.now()}`,
    workdays: Array.isArray(calendar.workdays) && calendar.workdays.length > 0
      ? calendar.workdays.map(Number)
      : [1, 2, 3, 4, 5],
    startHour: Number(calendar.startHour ?? 9),
    startMinute: Number(calendar.startMinute ?? 0),
    endHour: Number(calendar.endHour ?? 18),
    endMinute: Number(calendar.endMinute ?? 0),
    timezoneOffsetMinutes: Number(calendar.timezoneOffsetMinutes ?? 0),
    holidays: Array.isArray(calendar.holidays)
      ? calendar.holidays.map((h) => String(h).trim()).filter(Boolean)
      : [],
  };

  const idx = calendars.findIndex((c) => c.id === normalized.id);
  if (idx >= 0) {
    calendars[idx] = normalized;
  } else {
    calendars.push(normalized);
  }
  await kvs.set(KEY_CALENDARS, calendars);
  return calendars;
}

export async function getConfiguredProjectKeys() {
  const stored = await kvs.get(KEY_PROJECT_KEYS);
  return Array.isArray(stored) ? stored : [];
}

async function registerProjectKey(projectKey) {
  const upper = String(projectKey || "").toUpperCase();
  if (!upper) return;
  const keys = await getConfiguredProjectKeys();
  if (!keys.includes(upper)) {
    keys.push(upper);
    await kvs.set(KEY_PROJECT_KEYS, keys);
  }
}

export async function getProjectConfig(projectKey) {
  const upper = String(projectKey || "").toUpperCase();
  if (!upper) {
    return {
      projectKey: "",
      rules: [],
      calendarId: "default",
      autoLabeling: true,
      autoCommentOnBreach: false,
    };
  }
  const stored = await kvs.get(projectConfigKey(upper));
  if (stored && Array.isArray(stored.rules)) {
    return stored;
  }
  // Default config with First Response 4h + Standard Resolution 3d ready out of the box
  const initial = {
    projectKey: upper,
    rules: [
      { ...STARTER_TEMPLATES[0] },
      { ...STARTER_TEMPLATES[2] },
    ],
    calendarId: "default",
    autoLabeling: true,
    autoCommentOnBreach: false,
  };
  await kvs.set(projectConfigKey(upper), initial);
  await registerProjectKey(upper);
  return initial;
}

export async function saveProjectConfig(projectKey, config) {
  const upper = String(projectKey || "").toUpperCase();
  const normalized = {
    projectKey: upper,
    rules: Array.isArray(config.rules) ? config.rules : [],
    calendarId: config.calendarId || "default",
    autoLabeling: config.autoLabeling !== false,
    autoCommentOnBreach: Boolean(config.autoCommentOnBreach),
  };
  await kvs.set(projectConfigKey(upper), normalized);
  await registerProjectKey(upper);
  return normalized;
}

export async function hasBreachAlertSent(issueKey, ruleId) {
  const flag = await kvs.get(alertDedupKey(issueKey, ruleId));
  return Boolean(flag);
}

export async function markBreachAlertSent(issueKey, ruleId) {
  await kvs.set(alertDedupKey(issueKey, ruleId), {
    sentAt: new Date().toISOString(),
  });
}
