/**
 * The agent's persistent state. Invoices and the audit trail live in
 * agent/data/ as plain JSON so the web app can read them too (the dashboard
 * polls /api/agent/state, which reads these files). Nothing secret is stored
 * here — the agent key lives only in agent/.env.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Invoice } from "./policy";

export const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const INVOICES_FILE = join(DATA_DIR, "invoices.json");
const STATE_FILE = join(DATA_DIR, "state.json");
const AUDIT_FILE = join(DATA_DIR, "audit.jsonl");

export interface AgentState {
  /** tUSD8 spent per UTC day, base units as decimal strings. */
  spentByDay: Record<string, string>;
  lastRun?: string;
  lastRunSummary?: string;
}

export function loadInvoices(): Invoice[] {
  return JSON.parse(readFileSync(INVOICES_FILE, "utf-8")) as Invoice[];
}

export function saveInvoices(invoices: Invoice[]): void {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(INVOICES_FILE, JSON.stringify(invoices, null, 2) + "\n", "utf-8");
}

export function loadState(): AgentState {
  if (!existsSync(STATE_FILE)) return { spentByDay: {} };
  return JSON.parse(readFileSync(STATE_FILE, "utf-8")) as AgentState;
}

export function saveState(state: AgentState): void {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + "\n", "utf-8");
}

export interface AuditEntry {
  at: string;
  invoiceId: string;
  verdict: "pay" | "skip";
  reason: string;
  txHash?: string;
}

export function appendAudit(entry: AuditEntry): void {
  mkdirSync(DATA_DIR, { recursive: true });
  appendFileSync(AUDIT_FILE, JSON.stringify(entry) + "\n", "utf-8");
}

export function loadAudit(): AuditEntry[] {
  if (!existsSync(AUDIT_FILE)) return [];
  return readFileSync(AUDIT_FILE, "utf-8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as AuditEntry);
}

/** UTC day key, e.g. "2026-12-10". */
export function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}
