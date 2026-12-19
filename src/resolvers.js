import Resolver from "@forge/resolver";
import {
  STARTER_TEMPLATES,
  evaluateAllSlasForIssue,
  computeComplianceSummary,
  exportComplianceCsv,
} from "./slaEngine.js";
import {
  getCalendars,
  saveCalendar,
  getProjectConfig,
  saveProjectConfig,
  getConfiguredProjectKeys,
} from "./storage.js";
import {
  getIssueWithChangelog,
  searchProjectIssues,
  listProjects,
} from "./jiraClient.js";

const resolver = new Resolver();

function indexCalendars(calendars) {
  const map = {};
  for (const c of calendars) {
    map[c.id] = c;
  }
  return map;
}

resolver.define("getIssueSla", async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  if (!issueKey) {
    return { error: "Missing issueKey", evaluations: [] };
  }

  const issue = await getIssueWithChangelog(issueKey, "user");
  const projectKey = issue?.fields?.project?.key || issueKey.split("-")[0];
  const [config, calendars] = await Promise.all([
    getProjectConfig(projectKey),
    getCalendars(),
  ]);

  const evaluations = evaluateAllSlasForIssue(
    issue,
    config.rules,
    indexCalendars(calendars)
  );

  return {
    issueKey,
    projectKey,
    evaluations,
    autoLabeling: config.autoLabeling,
  };
});

resolver.define("getProjectDashboard", async ({ payload, context }) => {
  const projectKey = payload?.projectKey || context?.extension?.project?.key;
  if (!projectKey) {
    return { error: "Missing projectKey" };
  }

  const [config, calendars, issues] = await Promise.all([
    getProjectConfig(projectKey),
    getCalendars(),
    searchProjectIssues(projectKey, { maxResults: 50, mode: "user" }),
  ]);

  const calMap = indexCalendars(calendars);
  const evaluations = [];
  for (const issue of issues) {
    const issueEvals = evaluateAllSlasForIssue(issue, config.rules, calMap);
    evaluations.push(...issueEvals);
  }

  const summary = computeComplianceSummary(evaluations);
  const csv = exportComplianceCsv(evaluations);

  return {
    projectKey,
    config,
    calendars,
    starterTemplates: STARTER_TEMPLATES,
    summary,
    evaluations: evaluations.slice(0, 100),
    csv,
  };
});

resolver.define("saveProjectConfig", async ({ payload, context }) => {
  const projectKey = payload?.projectKey || context?.extension?.project?.key;
  if (!projectKey) {
    throw new Error("Missing projectKey");
  }
  const saved = await saveProjectConfig(projectKey, payload.config || {});
  return { config: saved };
});

resolver.define("applyStarterTemplate", async ({ payload, context }) => {
  const projectKey = payload?.projectKey || context?.extension?.project?.key;
  const templateId = payload?.templateId;
  if (!projectKey || !templateId) {
    throw new Error("Missing projectKey or templateId");
  }

  const tpl = STARTER_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl) {
    throw new Error(`Unknown templateId: ${templateId}`);
  }

  const config = await getProjectConfig(projectKey);
  const exists = config.rules.some((r) => r.id === tpl.id || r.name === tpl.name);
  if (!exists) {
    config.rules.push({
      ...tpl,
      calendarId: config.calendarId || "default",
    });
    await saveProjectConfig(projectKey, config);
  }
  return { config, added: !exists };
});

resolver.define("getGlobalOverview", async () => {
  const [calendars, jiraProjects, configuredKeys] = await Promise.all([
    getCalendars(),
    listProjects("user").catch(() => []),
    getConfiguredProjectKeys(),
  ]);

  const calMap = indexCalendars(calendars);
  const projectKeySet = new Set(configuredKeys);
  for (const p of jiraProjects.slice(0, 5)) {
    projectKeySet.add(p.key);
  }

  const projectRows = [];
  const allEvaluations = [];

  for (const key of Array.from(projectKeySet).slice(0, 8)) {
    try {
      const [config, issues] = await Promise.all([
        getProjectConfig(key),
        searchProjectIssues(key, { maxResults: 30, mode: "user" }),
      ]);
      const evals = [];
      for (const issue of issues) {
        evals.push(...evaluateAllSlasForIssue(issue, config.rules, calMap));
      }
      allEvaluations.push(...evals);
      const summary = computeComplianceSummary(evals);
      const meta = jiraProjects.find((p) => p.key === key);
      projectRows.push({
        projectKey: key,
        projectName: meta?.name || key,
        ruleCount: config.rules.filter((r) => r.enabled !== false).length,
        autoLabeling: config.autoLabeling,
        summary,
      });
    } catch {
      // Skip inaccessible projects
    }
  }

  const overallSummary = computeComplianceSummary(allEvaluations);

  return {
    overallSummary,
    projects: projectRows,
    calendars,
  };
});

resolver.define("saveCalendar", async ({ payload }) => {
  if (!payload?.calendar) {
    throw new Error("Missing calendar payload");
  }
  const calendars = await saveCalendar(payload.calendar);
  return { calendars };
});

export const handler = resolver.getDefinitions();
