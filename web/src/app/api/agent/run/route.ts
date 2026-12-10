import { NextResponse } from "next/server";
import { explain } from "@/lib/errors";

/**
 * POST /api/agent/run — one autonomous pass of the AgentPay agent, on this
 * server. Runs the same runOnce() the CLI uses (agent/src/agent.ts): it reads
 * the invoice queue, applies the spending policy, pays what passes, and
 * records every decision in the audit trail.
 *
 * Needs AGENT_PRIVATE_KEY and CHECKOUT_ADDRESS in the server environment.
 * Without them the agent is not configured here and the route says so (503)
 * instead of failing — run `pnpm agent run` from the repo instead. The key
 * is never echoed back, logged, or included in any response.
 */
export const runtime = "nodejs";

export async function POST() {
  const key = process.env.AGENT_PRIVATE_KEY?.trim();
  const checkout = process.env.CHECKOUT_ADDRESS?.trim();
  if (!key || !checkout) {
    return NextResponse.json(
      { error: "Agent is not configured on this server (no AGENT_PRIVATE_KEY). Run `pnpm agent run` from the repo instead." },
      { status: 503 },
    );
  }
  try {
    const { runOnce } = await import("agentpay-agent");
    const result = await runOnce(process.env);
    return NextResponse.json({
      paid: result.paid.length,
      skipped: result.skipped.length,
      agent: result.agent,
      chainId: result.chainId,
      tusd8Balance: result.tusd8Balance,
      gasBalance: result.gasBalance,
      spentToday: result.spentToday,
    });
  } catch (e) {
    return NextResponse.json({ error: explain(e) }, { status: 500 });
  }
}
