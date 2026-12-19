import React from "react";
import { Lozenge } from "@forge/react";

export function formatMinutes(minutes: number): string {
  const n = Math.round(Number(minutes) || 0);
  const abs = Math.abs(n);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  let out = "";
  if (h > 0 && m > 0) out = `${h}h ${m}m`;
  else if (h > 0) out = `${h}h`;
  else out = `${m}m`;
  return n < 0 ? `${out} overdue` : out;
}

export function SlaStatusLozenge({ status }: { status: string }) {
  switch (status) {
    case "ON_TRACK":
      return <Lozenge appearance="inprogress">On Track</Lozenge>;
    case "AT_RISK":
      return <Lozenge appearance="moved">At Risk</Lozenge>;
    case "BREACHED":
      return <Lozenge appearance="removed" isBold>Breached</Lozenge>;
    case "BREACHED_MET":
      return <Lozenge appearance="removed">Breached (Done)</Lozenge>;
    case "PAUSED":
      return <Lozenge appearance="default">Paused</Lozenge>;
    case "MET":
      return <Lozenge appearance="success" isBold>Met</Lozenge>;
    default:
      return <Lozenge appearance="default">Not Started</Lozenge>;
  }
}
