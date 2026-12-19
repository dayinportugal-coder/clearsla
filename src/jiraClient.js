import api, { route } from "@forge/api";

const ISSUE_FIELDS = [
  "summary",
  "status",
  "issuetype",
  "priority",
  "created",
  "assignee",
  "labels",
  "project",
];

function clientFor(mode) {
  return mode === "app" ? api.asApp() : api.asUser();
}

export async function getIssueWithChangelog(issueKey, mode = "user") {
  const fieldsParam = ISSUE_FIELDS.join(",");
  const res = await clientFor(mode).requestJira(
    route`/rest/api/3/issue/${issueKey}?expand=changelog&fields=${fieldsParam}`,
    { headers: { Accept: "application/json" } }
  );
  if (!res.ok) {
    throw new Error(`Jira getIssue failed (${res.status}) for ${issueKey}`);
  }
  return res.json();
}

export async function searchProjectIssues(projectKey, { openOnly = false, maxResults = 50, mode = "user" } = {}) {
  const safeKey = String(projectKey || "").replace(/[^A-Za-z0-9_]/g, "");
  if (!safeKey) return [];

  const jql = openOnly
    ? `project = "${safeKey}" AND statusCategory != Done ORDER BY updated DESC`
    : `project = "${safeKey}" ORDER BY updated DESC`;

  const res = await clientFor(mode).requestJira(route`/rest/api/3/search/jql`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      jql,
      maxResults,
      fields: ISSUE_FIELDS,
      expand: "changelog",
    }),
  });

  if (!res.ok) {
    throw new Error(`Jira search failed (${res.status}) for project ${safeKey}`);
  }
  const data = await res.json();
  return Array.isArray(data.issues) ? data.issues : [];
}

export async function listProjects(mode = "user") {
  const res = await clientFor(mode).requestJira(
    route`/rest/api/3/project/search?maxResults=50`,
    { headers: { Accept: "application/json" } }
  );
  if (!res.ok) {
    throw new Error(`Jira listProjects failed (${res.status})`);
  }
  const data = await res.json();
  return Array.isArray(data.values)
    ? data.values.map((p) => ({ id: p.id, key: p.key, name: p.name }))
    : [];
}

export async function syncSlaLabels(issueKey, currentLabels, desiredState) {
  const labels = Array.isArray(currentLabels) ? [...currentLabels] : [];
  const hasAtRisk = labels.includes("sla-at-risk");
  const hasBreached = labels.includes("sla-breached");

  const wantBreached = desiredState === "BREACHED";
  const wantAtRisk = desiredState === "AT_RISK";

  const labelOps = [];
  if (wantBreached && !hasBreached) labelOps.push({ add: "sla-breached" });
  if (!wantBreached && hasBreached) labelOps.push({ remove: "sla-breached" });
  if (wantAtRisk && !hasAtRisk) labelOps.push({ add: "sla-at-risk" });
  if (!wantAtRisk && hasAtRisk) labelOps.push({ remove: "sla-at-risk" });

  // No-op avoids infinite update trigger loops
  if (labelOps.length === 0) {
    return false;
  }

  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: "PUT",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      update: {
        labels: labelOps,
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Jira syncSlaLabels failed (${res.status}) for ${issueKey}`);
  }
  return true;
}

export async function addBreachComment(issueKey, messageText) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      body: {
        type: "doc",
        version: 1,
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: messageText,
              },
            ],
          },
        ],
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Jira addBreachComment failed (${res.status}) for ${issueKey}`);
  }
  return true;
}
