import React, { useCallback, useEffect, useState } from "react";
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  useProductContext,
} from "@forge/react";
import { invoke } from "@forge/bridge";
import { formatMinutes, SlaStatusLozenge } from "./shared";

interface SlaEvaluation {
  ruleId: string;
  ruleName: string;
  status: string;
  elapsedMinutes: number;
  pausedMinutes: number;
  targetMinutes: number;
  remainingMinutes: number;
  percentElapsed: number;
  pauseReason: string | null;
}

interface IssueSlaPayload {
  issueKey: string;
  projectKey: string;
  evaluations: SlaEvaluation[];
  autoLabeling: boolean;
  error?: string;
}

function IssueContextApp() {
  const context = useProductContext();
  const issueKey =
    (context?.extension as { issue?: { key?: string } } | undefined)?.issue?.key ?? "";

  const [data, setData] = useState<IssueSlaPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!issueKey) return;
    setLoading(true);
    setError(null);
    try {
      const res = (await invoke("getIssueSla", { issueKey })) as IssueSlaPayload;
      if (res?.error) setError(res.error);
      else setData(res);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, [issueKey]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Calculating business-hours SLA...</Text>
      </Inline>
    );
  }

  if (error) {
    return (
      <SectionMessage appearance="error" title="Could not load SLA">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }

  const evals = data?.evaluations ?? [];

  return (
    <Stack space="space.150">
      <Inline spread="space-between" alignBlock="center">
        <Heading as="h4">Active SLAs ({evals.length})</Heading>
        <Button appearance="subtle" onClick={load}>
          Refresh
        </Button>
      </Inline>

      {evals.length === 0 ? (
        <SectionMessage appearance="information">
          <Text>No SLA rules match this issue type or priority. Configure rules in Project Settings → ClearSLA.</Text>
        </SectionMessage>
      ) : (
        evals.map((ev) => (
          <Box
            key={ev.ruleId}
            padding="space.150"
            backgroundColor="color.background.neutral.subtle"
          >
            <Stack space="space.075">
              <Inline spread="space-between" alignBlock="center">
                <Text>{ev.ruleName}</Text>
                <SlaStatusLozenge status={ev.status} />
              </Inline>
              <Text>
                {ev.status === "MET" || ev.status === "BREACHED_MET"
                  ? `Completed in ${formatMinutes(ev.elapsedMinutes)} (Goal: ${formatMinutes(ev.targetMinutes)})`
                  : ev.remainingMinutes < 0
                    ? `${formatMinutes(ev.remainingMinutes)} (Goal: ${formatMinutes(ev.targetMinutes)})`
                    : `${formatMinutes(ev.remainingMinutes)} remaining of ${formatMinutes(ev.targetMinutes)}`}
              </Text>
              <Text>
                Elapsed: {formatMinutes(ev.elapsedMinutes)} ({ev.percentElapsed}%)
                {ev.pausedMinutes > 0 ? ` · Paused: ${formatMinutes(ev.pausedMinutes)}` : ""}
              </Text>
              {ev.pauseReason ? (
                <Text>Paused reason: {ev.pauseReason}</Text>
              ) : null}
            </Stack>
          </Box>
        ))
      )}
    </Stack>
  );
}

ForgeReconciler.render(<IssueContextApp />);
