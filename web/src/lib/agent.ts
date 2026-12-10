import type { Address } from "viem";

/**
 * AgentPay — the autonomous payment agent. One address pays, one merchant
 * receives, and the policy in `policy` is the safety control. These are
 * public testnet addresses; the agent's private key is never in this file.
 */
export const AGENT_ADDRESS = "0x4A36de4D32fDAC29f7C0DAC8aDe33Fe6A5Ef7c77" as Address;
export const MERCHANT_ADDRESS = "0x764af90636dB4E67EAB4D70f7BB932D0faF4E4Ba" as Address;

/** tUSD8 (6 decimals) the agent may spend on one invoice / in one UTC day. */
export const POLICY_DEFAULTS = {
  maxPerPayment: "5",
  dailyBudget: "5",
} as const;

export interface AgentPolicy {
  maxPerPayment: string;
  dailyBudget: string;
  allowedMerchants: Address[];
}

export interface AgentInvoice {
  id: string;
  service: string;
  provider: string;
  merchant: Address;
  /** tUSD8 amount, decimal string (e.g. "1.00"). */
  amount: string;
  dueAt: string;
  status: "pending" | "paid" | "skipped";
  txHash?: string;
  paidAt?: string;
  decision?: string;
}

export interface AgentStateData {
  /** tUSD8 spent per UTC day, base units as decimal strings. */
  spentByDay: Record<string, string>;
  lastRun?: string;
  lastRunSummary?: string;
}

export interface AuditEntry {
  at: string;
  invoiceId: string;
  verdict: "pay" | "skip";
  reason: string;
  txHash?: string;
}

export interface AgentStateResponse {
  invoices: AgentInvoice[];
  state: AgentStateData;
  audit: AuditEntry[];
  agentAddress: Address;
  merchantAddress: Address;
  policy: AgentPolicy;
}
