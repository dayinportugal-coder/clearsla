import React, { useCallback, useEffect, useState } from "react";
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  Lozenge,
  Spinner,
  Stack,
  Text,
} from "@forge/react";
import { invoke } from "@forge/bridge";

interface GadgetPayload {
  overallSummary: {
    total: number;
    met: number;
    atRisk: number;
    breached: number;
    breachedMet: number;
    compliancePercent: number;
  };
  projects: Array<{ projectKey: string }>;
}

function DashboardGadgetApp() {
  const [data, setData] = useState<GadgetPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = (await invoke("getGlobalOverview")) as GadgetPayload;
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
      <Box padding="space.200">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text>Loading ClearSLA summary...</Text>
        </Inline>
      </Box>
    );
  }

  const s = data.overallSummary;
  const breachedTotal = s.breached + s.breachedMet;

  return (
    <Box padding="space.200">
      <Stack space="space.150">
        <Inline spread="space-between" alignBlock="center">
          <Heading as="h4">ClearSLA Compliance Summary</Heading>
          <Button appearance="subtle" onClick={load}>
            Refresh
          </Button>
        </Inline>

        <Inline space="space.200">
          <Box padding="space.150" backgroundColor="color.background.neutral.subtle">
            <Stack space="space.050">
              <Lozenge appearance="success" isBold>Met %</Lozenge>
              <Heading as="h3">{s.compliancePercent}%</Heading>
            </Stack>
          </Box>
          <Box padding="space.150" backgroundColor="color.background.neutral.subtle">
            <Stack space="space.050">
              <Lozenge appearance="moved">At Risk</Lozenge>
              <Heading as="h3">{s.atRisk}</Heading>
            </Stack>
          </Box>
          <Box padding="space.150" backgroundColor="color.background.neutral.subtle">
            <Stack space="space.050">
              <Lozenge appearance="removed" isBold>Breached</Lozenge>
              <Heading as="h3">{breachedTotal}</Heading>
            </Stack>
          </Box>
        </Inline>

        <Text>
          Tracking {s.total} SLA evaluations across {data.projects.length} project(s).
        </Text>
      </Stack>
    </Box>
  );
}

ForgeReconciler.render(<DashboardGadgetApp />);
