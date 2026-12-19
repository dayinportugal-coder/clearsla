import {
  SLA_STATUS,
  evaluateAllSlasForIssue,
  formatDuration,
} from "./slaEngine.js";
import {
  getCalendars,
  getConfiguredProjectKeys,
  getProjectConfig,
  hasBreachAlertSent,
  markBreachAlertSent,
} from "./storage.js";
import {
  getIssueWithChangelog,
  searchProjectIssues,
  syncSlaLabels,
  addBreachComment,
} from "./jiraClient.js";

function indexCalendars(calendars) {
  const map = {};
  for (const c of calendars) {
    map[c.id] = c;
  }
  return map;
}

function worstActiveState(evaluations) {
  if (evaluations.some((e) => e.status === SLA_STATUS.BREACHED)) {
    return SLA_STATUS.BREACHED;
  }
  if (evaluations.some((e) => e.status === SLA_STATUS.AT_RISK)) {
    return SLA_STATUS.AT_RISK;
  }
  return SLA_STATUS.ON_TRACK;
}

export async function onIssueEvent(event) {
  const issueKey = event?.issue?.key;
  const projectKey = event?.issue?.fields?.project?.key || (issueKey ? issueKey.split("-")[0] : "");
  if (!issueKey || !projectKey) return;

  const [config, calendars] = await Promise.all([
    getProjectConfig(projectKey),
    getCalendars(),
  ]);

  if (!config.autoLabeling || !config.rules.length) return;

  const issue = await getIssueWithChangelog(issueKey, "app");
  const evaluations = evaluateAllSlasForIssue(issue, config.rules, indexCalendars(calendars));
  const desired = worstActiveState(evaluations);

  await syncSlaLabels(issueKey, issue?.fields?.labels || [], desired);
}

export async function onHourlyScan() {
  const [projectKeys, calendars] = await Promise.all([
    getConfiguredProjectKeys(),
    getCalendars(),
  ]);
  const calMap = indexCalendars(calendars);

  for (const projectKey of projectKeys) {
    try {
      const config = await getProjectConfig(projectKey);
      if (!config.rules.length) continue;

      const issues = await searchProjectIssues(projectKey, {
        openOnly: true,
        maxResults: 50,
        mode: "app",
      });

      for (const issue of issues) {
        const evaluations = evaluateAllSlasForIssue(issue, config.rules, calMap);

        if (config.autoLabeling) {
          const desired = worstActiveState(evaluations);
          await syncSlaLabels(issue.key, issue?.fields?.labels || [], desired).catch(() => {});
        }

        if (config.autoCommentOnBreach) {
          for (const ev of evaluations) {
            if (ev.status !== SLA_STATUS.BREACHED) continue;
            const alreadySent = await hasBreachAlertSent(issue.key, ev.ruleId);
            if (alreadySent) continue;

            const text = `[ClearSLA Alert] SLA "${ev.ruleName}" has breached (${formatDuration(ev.elapsedMinutes)} elapsed vs ${formatDuration(ev.targetMinutes)} target).`;
            await addBreachComment(issue.key, text).catch(() => {});
            await markBreachAlertSent(issue.key, ev.ruleId);
          }
        }
      }
    } catch {
      // Continue scanning remaining projects
    }
  }
}
