import React, { useCallback, useEffect, useState } from "react";
import ForgeReconciler, {
  Box,
  Button,
  DynamicTable,
  Heading,
  Inline,
  Spinner,
  Stack,
  Text,
} from "@forge/react";
import { invoke } from "@forge/bridge";
import { formatMinutes } from "./shared";

interface GlobalPayload {
  overallSummary: {
    total: number;
    met: number;
    onTrack: number;
    atRisk: number;
    breached: number;
    breachedMet: number;
    compliancePercent: number;
    avgElapsedMinutes: number;
  };
  projects: Array<{
    projectKey: string;
    projectName: string;
    ruleCount: number;
    autoLabeling: boolean;
    summary: {
      total: number;
      met: number;
      atRisk: number;
      breached: number;
      breachedMet: number;
      compliancePercent: number;
    };
  }>;
  calendars: Array<{
    id: string;
    name: string;
    startHour: number;
    endHour: number;
    timezoneOffsetMinutes: number;
    holidays: string[];
  }>;
}

function GlobalPageApp() {
  const [data, setData] = useState<GlobalPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = (await invoke("getGlobalOverview")) as GlobalPayload;
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading || !data) {
    return (
      <Box padding="space.300">
        <Inline space="space.150" alignBlock="center">
          <Spinner />
          <Text>Loading cross-project SLA overview...</Text>
        </Inline>
      </Box>
    );
  }

  const { overallSummary, projects, calendars } = data;

  const head = {
    cells: [
      { key: "project", content: "Project" },
      { key: "rules", content: "Active Rules" },
      { key: "compliance", content: "Compliance %" },
      { key: "met", content: "Met" },
      { key: "atRisk", content: "At Risk" },
      { key: "breached", content: "Breached" },
    ],
  };

  const rows = projects.map((p) => ({
    key: p.projectKey,
    cells: [
      { key: "project", content: `${p.projectKey} — ${p.projectName}` },
      { key: "rules", content: String(p.ruleCount) },
      { key: "compliance", content: `${p.summary.compliancePercent}%` },
      { key: "met", content: String(p.summary.met) },
      { key: "atRisk", content: String(p.summary.atRisk) },
      { key: "breached", content: String(p.summary.breached + p.summary.breachedMet) },
    ],
  }));

  return (
    <Box padding="space.300">
      <Stack space="space.250">
        <Inline spread="space-between" alignBlock="center">
          <Stack space="space.050">
            <Heading as="h2">ClearSLA — Cross-Project Overview</Heading>
            <Text>Site-wide SLA compliance &amp; shared business-hours calendars (100% Runs on Atlassian).</Text>
          </Stack>
          <Button appearance="primary" onClick={load}>
            Refresh
          </Button>
        </Inline>

        <Inline space="space.200">
          <Box padding="space.200" backgroundColor="color.background.neutral.subtle">
            <Stack space="space.050">
              <Text>Overall Compliance</Text>
              <Heading as="h3">{overallSummary.compliancePercent}%</Heading>
            </Stack>
          </Box>
          <Box padding="space.200" backgroundColor="color.background.neutral.subtle">
            <Stack space="space.050">
              <Text>At Risk</Text>
              <Heading as="h3">{overallSummary.atRisk}</Heading>
            </Stack>
          </Box>
          <Box padding="space.200" backgroundColor="color.background.neutral.subtle">
            <Stack space="space.050">
              <Text>Breached</Text>
              <Heading as="h3">{overallSummary.breached + overallSummary.breachedMet}</Heading>
            </Stack>
          </Box>
          <Box padding="space.200" backgroundColor="color.background.neutral.subtle">
            <Stack space="space.050">
              <Text>Avg Elapsed</Text>
              <Heading as="h3">{formatMinutes(overallSummary.avgElapsedMinutes)}</Heading>
            </Stack>
          </Box>
        </Inline>

        <Stack space="space.100">
          <Heading as="h3">Projects</Heading>
          <DynamicTable
            head={head}
            rows={rows}
            emptyView={<Text>Open ClearSLA inside any Jira project to start tracking SLAs.</Text>}
          />
        </Stack>

        <Stack space="space.100">
          <Heading as="h3">Shared Business Calendars ({calendars.length})</Heading>
          {calendars.map((c) => (
            <Box key={c.id} padding="space.150" backgroundColor="color.background.neutral.subtle">
              <Stack space="space.050">
                <Heading as="h5">{c.name}</Heading>
                <Text>
                  Hours: {String(c.startHour).padStart(2, "0")}:00–{String(c.endHour).padStart(2, "0")}:00
                  (UTC offset: {c.timezoneOffsetMinutes}m) · Holidays: {c.holidays.length}
                </Text>
              </Stack>
            </Box>
          ))}
        </Stack>
      </Stack>
    </Box>
  );
}

ForgeReconciler.render(<GlobalPageApp />);
