/**
 * AgentPay policy — the rules the autonomous agent must obey before it pays.
 * The policy is transparent (it is printed on every run and shown in the web
 * app) and it is the agent's safety control: no payment may exceed the
 * per-payment cap, the daily budget, or go to a merchant outside the allowlist.
 * The agent never invents a price: it pays exactly the invoice amount.
 */
import { parseUnits, type Address } from "viem";
import { TUSD8_DECIMALS } from "@aevum-kit/aevum";

export interface Policy {
  /** Max tUSD8 for a single invoice (e.g. "5"). */
  maxPerPayment: string;
  /** Max tUSD8 the agent may spend in one UTC day (e.g. "5"). */
  dailyBudget: string;
  /** Merchants the agent is allowed to pay. */
  allowedMerchants: Address[];
}

export function policyFromEnv(env: NodeJS.ProcessEnv): Policy {
  const merchants = (env.ALLOWED_MERCHANTS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean) as Address[];
  return {
    maxPerPayment: env.MAX_PER_PAYMENT?.trim() || "5",
    dailyBudget: env.DAILY_BUDGET?.trim() || "5",
    allowedMerchants: merchants,
  };
}

export interface Invoice {
  id: string;
  service: string;
  provider: string;
  merchant: Address;
  /** tUSD8 amount, decimal string (e.g. "1.00"). */
  amount: string;
  /** ISO timestamp; the invoice is payable once this time has passed. */
  dueAt: string;
  status: "pending" | "paid" | "skipped";
  txHash?: string;
  paidAt?: string;
  decision?: string;
}

export type Decision =
  | { verdict: "pay"; reason: string }
  | { verdict: "skip"; reason: string };

/**
 * Decide whether the agent may pay this invoice right now. Pure function —
 * no network, no signing — so the decision is auditable and reproducible.
 */
export function decide(
  invoice: Invoice,
  policy: Policy,
  opts: { now: Date; spentToday: bigint; balance: bigint },
): Decision {
  const amount = parseUnits(invoice.amount, TUSD8_DECIMALS);
  if (invoice.status === "paid") return { verdict: "skip", reason: "already paid" };
  if (new Date(invoice.dueAt) > opts.now) return { verdict: "skip", reason: "not due yet" };
  if (amount <= 0n) return { verdict: "skip", reason: "amount is zero" };
  if (amount > parseUnits(policy.maxPerPayment, TUSD8_DECIMALS)) {
    return { verdict: "skip", reason: `amount ${invoice.amount} exceeds per-payment cap ${policy.maxPerPayment} tUSD8` };
  }
  if (!policy.allowedMerchants.some((m) => m.toLowerCase() === invoice.merchant.toLowerCase())) {
    return { verdict: "skip", reason: `merchant ${invoice.merchant} is not on the allowlist` };
  }
  if (opts.spentToday + amount > parseUnits(policy.dailyBudget, TUSD8_DECIMALS)) {
    return { verdict: "skip", reason: `would exceed daily budget ${policy.dailyBudget} tUSD8 (spent ${opts.spentToday} base units today)` };
  }
  if (amount > opts.balance) {
    return { verdict: "skip", reason: `insufficient tUSD8 balance for ${invoice.amount}` };
  }
  return {
    verdict: "pay",
    reason: `under cap ${policy.maxPerPayment}, merchant allowlisted, within daily budget ${policy.dailyBudget}`,
  };
}
