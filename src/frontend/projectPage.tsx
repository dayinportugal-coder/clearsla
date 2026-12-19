import React, { useCallback, useEffect, useState } from "react";
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  DynamicTable,
  Heading,
  Inline,
  SectionMessage,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  TextArea,
  Textfield,
  Toggle,
  useProductContext,
} from "@forge/react";
import { invoke } from "@forge/bridge";
import { formatMinutes, SlaStatusLozenge } from "./shared";

interface SlaRule {
  id: string;
  name: string;
  description?: string;
  targetMinutes: number;
  startStatuses: string[];
  pauseStatuses: string[];
  stopStatuses: string[];
  issueTypes: string[];
  priorities: string[];
  calendarId: string;
  enabled: boolean;
}

interface BusinessCalendar {
  id: string;
  name: string;
  workdays: number[];
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
  timezoneOffsetMinutes: number;
  holidays: string[];
}

interface ProjectPayload {
  projectKey: string;
  config: {
    projectKey: string;
    rules: SlaRule[];
    calendarId: string;
    autoLabeling: boolean;
    autoCommentOnBreach: boolean;
  };
  calendars: BusinessCalendar[];
  starterTemplates: SlaRule[];
  summary: {
    total: number;
    met: number;
    breachedMet: number;
    onTrack: number;
    atRisk: number;
    breached: number;
    paused: number;
    compliancePercent: number;
    avgElapsedMinutes: number;
  };
  evaluations: Array<{
    issueKey: string;
    summary: string;
    issueStatus: string;
    priority: string;
    ruleName: string;
    status: string;
    elapsedMinutes: number;
    targetMinutes: number;
    remainingMinutes: number;
  }>;
  csv: string;
}

function splitCsv(text: string): string[] {
  return text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function ProjectPageApp() {
  const context = useProductContext();
  const projectKey =
    (context?.extension as { project?: { key?: string } } | undefined)?.project?.key ?? "";

  const [data, setData] = useState<ProjectPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCsv, setShowCsv] = useState(false);

  // New rule form state
  const [ruleName, setRuleName] = useState("");
  const [targetHours, setTargetHours] = useState("4");
  const [startStatuses, setStartStatuses] = useState("To Do, Open, New");
  const [pauseStatuses, setPauseStatuses] = useState("Waiting for Customer, On Hold");
  const [stopStatuses, setStopStatuses] = useState("Done, Resolved, Closed");

  // Calendar editor state
  const [calName, setCalName] = useState("Standard Business Hours (Mon–Fri, 09:00–18:00 UTC)");
  const [calStartHour, setCalStartHour] = useState("9");
  const [calEndHour, setCalEndHour] = useState("18");
  const [calOffset, setCalOffset] = useState("0");
  const [calHolidays, setCalHolidays] = useState("");

  const load = useCallback(async () => {
    if (!projectKey) return;
    setLoading(true);
    try {
      const res = (await invoke("getProjectDashboard", { projectKey })) as ProjectPayload;
      setData(res);
      const activeCal =
        res.calendars.find((c) => c.id === res.config.calendarId) || res.calendars[0];
      if (activeCal) {
        setCalName(activeCal.name);
        setCalStartHour(String(activeCal.startHour));
        setCalEndHour(String(activeCal.endHour));
        setCalOffset(String(activeCal.timezoneOffsetMinutes));
        setCalHolidays((activeCal.holidays || []).join(", "));
      }
    } catch (e) {
      setNotice(`Error loading dashboard: ${String(e)}`);
    } finally {
      setLoading(false);
    }
  }, [projectKey]);

  useEffect(() => {
    load();
  }, [load]);

  const handleApplyTemplate = async (templateId: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = (await invoke("applyStarterTemplate", {
        projectKey,
        templateId,
      })) as { added: boolean };
      setNotice(res.added ? "Starter SLA rule added." : "That starter rule is already active.");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleAddRule = async () => {
    if (!data || !ruleName.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      const nextRule: SlaRule = {
        id: `rule-${Date.now()}`,
        name: ruleName.trim(),
        targetMinutes: Math.max(15, Math.round((Number(targetHours) || 4) * 60)),
        startStatuses: splitCsv(startStatuses),
        pauseStatuses: splitCsv(pauseStatuses),
        stopStatuses: splitCsv(stopStatuses),
        issueTypes: [],
        priorities: [],
        calendarId: data.config.calendarId || "default",
        enabled: true,
      };
      const nextConfig = {
        ...data.config,
        rules: [...data.config.rules, nextRule],
      };
      await invoke("saveProjectConfig", { projectKey, config: nextConfig });
      setRuleName("");
      setNotice(`Added rule "${nextRule.name}".`);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    if (!data) return;
    setBusy(true);
    try {
      const nextConfig = {
        ...data.config,
        rules: data.config.rules.filter((r) => r.id !== ruleId),
      };
      await invoke("saveProjectConfig", { projectKey, config: nextConfig });
      setNotice("Rule removed.");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAutomation = async (
    field: "autoLabeling" | "autoCommentOnBreach",
    value: boolean
  ) => {
    if (!data) return;
    setBusy(true);
    try {
      const nextConfig = { ...data.config, [field]: value };
      await invoke("saveProjectConfig", { projectKey, config: nextConfig });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCalendar = async () => {
    if (!data) return;
    setBusy(true);
    setNotice(null);
    try {
      const activeId = data.config.calendarId || "default";
      await invoke("saveCalendar", {
        calendar: {
          id: activeId,
          name: calName.trim() || "Business Hours",
          workdays: [1, 2, 3, 4, 5],
          startHour: Math.max(0, Math.min(23, Number(calStartHour) || 9)),
          startMinute: 0,
          endHour: Math.max(1, Math.min(24, Number(calEndHour) || 18)),
          endMinute: 0,
          timezoneOffsetMinutes: Number(calOffset) || 0,
          holidays: splitCsv(calHolidays),
        },
      });
      setNotice("Business-hours calendar saved.");
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (loading || !data) {
    return (
      <Box padding="space.300">
        <Inline space="space.150" alignBlock="center">
          <Spinner />
          <Text>Loading ClearSLA for project {projectKey}...</Text>
        </Inline>
      </Box>
    );
  }

  const { summary, evaluations, config, starterTemplates } = data;

  const tableHead = {
    cells: [
      { key: "key", content: "Issue" },
      { key: "summary", content: "Summary" },
      { key: "rule", content: "SLA Rule" },
      { key: "status", content: "Status" },
      { key: "elapsed", content: "Elapsed" },
      { key: "remaining", content: "Remaining / Overdue" },
    ],
  };

  const tableRows = evaluations.map((ev, idx) => ({
    key: `${ev.issueKey}-${ev.ruleName}-${idx}`,
    cells: [
      { key: "key", content: ev.issueKey },
      { key: "summary", content: ev.summary.slice(0, 60) },
      { key: "rule", content: ev.ruleName },
      { key: "status", content: <SlaStatusLozenge status={ev.status} /> },
      { key: "elapsed", content: formatMinutes(ev.elapsedMinutes) },
      { key: "remaining", content: formatMinutes(ev.remainingMinutes) },
    ],
  }));

  return (
    <Box padding="space.300">
      <Stack space="space.250">
        <Inline spread="space-between" alignBlock="center">
          <Stack space="space.050">
            <Heading as="h2">ClearSLA — {projectKey}</Heading>
            <Text>Deterministic business-hours SLA tracking &amp; breach alerts (100% Runs on Atlassian).</Text>
          </Stack>
          <ButtonGroup>
            <Button onClick={() => setShowCsv((v) => !v)}>
              {showCsv ? "Hide CSV Export" : "Export CSV"}
            </Button>
            <Button appearance="primary" onClick={load} isDisabled={busy}>
              Refresh
            </Button>
          </ButtonGroup>
        </Inline>

        {notice ? (
          <SectionMessage appearance="information">
            <Text>{notice}</Text>
          </SectionMessage>
        ) : null}

        <Tabs id="clearsla-project-tabs">
          <TabList>
            <Tab>Compliance Dashboard</Tab>
            <Tab>SLA Rules ({config.rules.length})</Tab>
            <Tab>Business Hours &amp; Holidays</Tab>
          </TabList>

          <TabPanel>
            <Stack space="space.200">
              <Inline space="space.200">
                <Box padding="space.200" backgroundColor="color.background.neutral.subtle">
                  <Stack space="space.050">
                    <Text>Compliance Rate</Text>
                    <Heading as="h3">{summary.compliancePercent}%</Heading>
                  </Stack>
                </Box>
                <Box padding="space.200" backgroundColor="color.background.neutral.subtle">
                  <Stack space="space.050">
                    <Text>Met</Text>
                    <Heading as="h3">{summary.met}</Heading>
                  </Stack>
                </Box>
                <Box padding="space.200" backgroundColor="color.background.neutral.subtle">
                  <Stack space="space.050">
                    <Text>At Risk</Text>
                    <Heading as="h3">{summary.atRisk}</Heading>
                  </Stack>
                </Box>
                <Box padding="space.200" backgroundColor="color.background.neutral.subtle">
                  <Stack space="space.050">
                    <Text>Breached</Text>
                    <Heading as="h3">{summary.breached + summary.breachedMet}</Heading>
                  </Stack>
                </Box>
                <Box padding="space.200" backgroundColor="color.background.neutral.subtle">
                  <Stack space="space.050">
                    <Text>Avg Elapsed</Text>
                    <Heading as="h3">{formatMinutes(summary.avgElapsedMinutes)}</Heading>
                  </Stack>
                </Box>
              </Inline>

              {showCsv ? (
                <Stack space="space.100">
                  <Heading as="h4">1-Click CSV Compliance Export (RFC 4180)</Heading>
                  <TextArea value={data.csv} isReadOnly minimumRows={6} />
                </Stack>
              ) : null}

              <DynamicTable
                head={tableHead}
                rows={tableRows}
                rowsPerPage={15}
                emptyView={<Text>No issues evaluated yet in {projectKey}.</Text>}
              />
            </Stack>
          </TabPanel>

          <TabPanel>
            <Stack space="space.250">
              <Stack space="space.100">
                <Heading as="h4">One-Click Starter Templates</Heading>
                <Inline space="space.100">
                  {starterTemplates.map((tpl) => (
                    <Button
                      key={tpl.id}
                      onClick={() => handleApplyTemplate(tpl.id)}
                      isDisabled={busy}
                    >
                      + {tpl.name}
                    </Button>
                  ))}
                </Inline>
              </Stack>

              <Stack space="space.100">
                <Heading as="h4">Breach Alert Automation</Heading>
                <Inline space="space.200" alignBlock="center">
                  <Toggle
                    id="toggle-autolabel"
                    isChecked={config.autoLabeling}
                    onChange={(e) => handleToggleAutomation("autoLabeling", e.target.checked)}
                  />
                  <Text>Auto-apply sla-at-risk &amp; sla-breached labels on issue updates and hourly scan</Text>
                </Inline>
                <Inline space="space.200" alignBlock="center">
                  <Toggle
                    id="toggle-autocomment"
                    isChecked={config.autoCommentOnBreach}
                    onChange={(e) => handleToggleAutomation("autoCommentOnBreach", e.target.checked)}
                  />
                  <Text>Post one-time breach alert comment on open breached issues (deduplicated)</Text>
                </Inline>
              </Stack>

              <Stack space="space.100">
                <Heading as="h4">Active SLA Rules</Heading>
                {config.rules.map((r) => (
                  <Box
                    key={r.id}
                    padding="space.150"
                    backgroundColor="color.background.neutral.subtle"
                  >
                    <Inline spread="space-between" alignBlock="center">
                      <Stack space="space.050">
                        <Heading as="h5">
                          {r.name} — Goal: {formatMinutes(r.targetMinutes)}
                        </Heading>
                        <Text>
                          Start: {r.startStatuses.join(", ") || "Any"} | Pause:{" "}
                          {r.pauseStatuses.join(", ") || "None"} | Stop:{" "}
                          {r.stopStatuses.join(", ") || "Done"}
                        </Text>
                      </Stack>
                      <Button
                        appearance="subtle"
                        onClick={() => handleDeleteRule(r.id)}
                        isDisabled={busy}
                      >
                        Remove
                      </Button>
                    </Inline>
                  </Box>
                ))}
              </Stack>

              <Stack space="space.100">
                <Heading as="h4">Add Custom SLA Rule</Heading>
                <Textfield
                  name="ruleName"
                  placeholder="Rule name (e.g. VIP Support Response 2h)"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                />
                <Textfield
                  name="targetHours"
                  placeholder="Target business hours (e.g. 4)"
                  value={targetHours}
                  onChange={(e) => setTargetHours(e.target.value)}
                />
                <Textfield
                  name="startStatuses"
                  placeholder="Start statuses (comma-separated)"
                  value={startStatuses}
                  onChange={(e) => setStartStatuses(e.target.value)}
                />
                <Textfield
                  name="pauseStatuses"
                  placeholder="Pause statuses (comma-separated)"
                  value={pauseStatuses}
                  onChange={(e) => setPauseStatuses(e.target.value)}
                />
                <Textfield
                  name="stopStatuses"
                  placeholder="Stop statuses (comma-separated)"
                  value={stopStatuses}
                  onChange={(e) => setStopStatuses(e.target.value)}
                />
                <Button appearance="primary" onClick={handleAddRule} isDisabled={busy}>
                  Add SLA Rule
                </Button>
              </Stack>
            </Stack>
          </TabPanel>

          <TabPanel>
            <Stack space="space.150">
              <Heading as="h4">Business Hours Calendar (Mon–Fri)</Heading>
              <Textfield
                name="calName"
                placeholder="Calendar name"
                value={calName}
                onChange={(e) => setCalName(e.target.value)}
              />
              <Inline space="space.150">
                <Textfield
                  name="calStartHour"
                  placeholder="Start hour (0–23)"
                  value={calStartHour}
                  onChange={(e) => setCalStartHour(e.target.value)}
                />
                <Textfield
                  name="calEndHour"
                  placeholder="End hour (1–24)"
                  value={calEndHour}
                  onChange={(e) => setCalEndHour(e.target.value)}
                />
                <Textfield
                  name="calOffset"
                  placeholder="UTC offset minutes (e.g. -300 for UTC-5)"
                  value={calOffset}
                  onChange={(e) => setCalOffset(e.target.value)}
                />
              </Inline>
              <Textfield
                name="calHolidays"
                placeholder="Holidays YYYY-MM-DD (comma-separated, e.g. 2026-12-25, 2027-01-01)"
                value={calHolidays}
                onChange={(e) => setCalHolidays(e.target.value)}
              />
              <Button appearance="primary" onClick={handleSaveCalendar} isDisabled={busy}>
                Save Business Calendar
              </Button>
            </Stack>
          </TabPanel>
        </Tabs>
      </Stack>
    </Box>
  );
}

ForgeReconciler.render(<ProjectPageApp />);
