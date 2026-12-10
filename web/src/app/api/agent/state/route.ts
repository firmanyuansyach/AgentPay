import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { NextResponse } from "next/server";
import type { Address } from "viem";
import { AGENT_ADDRESS, MERCHANT_ADDRESS, POLICY_DEFAULTS, type AgentInvoice, type AgentStateData, type AgentStateResponse, type AuditEntry } from "@/lib/agent";

/**
 * GET /api/agent/state — the AgentPay dashboard's read model. Reads the agent's
 * plain-JSON state files (agent/data/) and returns the invoice queue, the daily
 * spend state, the audit trail, and the agent's identity and policy.
 *
 * The data dir comes from AGENT_DATA_DIR (absolute, or relative to the process
 * working directory). Without it, the route looks for agent/data next to the
 * working directory, then one level up (the web app runs from web/, the repo
 * root is its parent). Missing files are not an error: the dashboard starts
 * empty before the agent's first run.
 */
export const runtime = "nodejs";

function resolveDataDir(): string {
  const configured = process.env.AGENT_DATA_DIR?.trim();
  const candidates = configured
    ? [isAbsolute(configured) ? configured : resolve(/* turbopackIgnore: true */ process.cwd(), configured)]
    : [];
  candidates.push(
    join(process.cwd(), "agent", "data"),
    join(process.cwd(), "..", "agent", "data"),
    join(process.cwd(), "..", "..", "agent", "data"),
  );
  for (const dir of candidates) {
    if (existsSync(join(dir, "invoices.json"))) return dir;
  }
  return candidates[0];
}

function readJson<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as T;
  } catch {
    return fallback;
  }
}

function readAudit(path: string): AuditEntry[] {
  try {
    return readFileSync(path, "utf-8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as AuditEntry);
  } catch {
    return [];
  }
}

export async function GET() {
  const dir = resolveDataDir();
  const invoices = readJson<AgentInvoice[]>(join(dir, "invoices.json"), []);
  const state = readJson<AgentStateData>(join(dir, "state.json"), { spentByDay: {} });
  const audit = readAudit(join(dir, "audit.jsonl"));
  const allowedMerchants = (process.env.ALLOWED_MERCHANTS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean) as Address[];

  const body: AgentStateResponse = {
    invoices,
    state,
    audit,
    agentAddress: AGENT_ADDRESS,
    merchantAddress: MERCHANT_ADDRESS,
    policy: {
      maxPerPayment: process.env.MAX_PER_PAYMENT?.trim() || POLICY_DEFAULTS.maxPerPayment,
      dailyBudget: process.env.DAILY_BUDGET?.trim() || POLICY_DEFAULTS.dailyBudget,
      allowedMerchants: allowedMerchants.length ? allowedMerchants : [MERCHANT_ADDRESS],
    },
  };
  return NextResponse.json(body);
}
