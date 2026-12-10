/**
 * AgentPay agent CLI.
 *   pnpm agent run     — one autonomous pass over the invoice queue
 *   pnpm agent status  — agent wallet, balances, policy, invoice queue
 *   pnpm agent watch   — run a pass every N seconds (AGENT_INTERVAL_S, default 60)
 */
import { formatUnits } from "viem";
import { createPublicClient, http } from "viem";
import { aevumFork, aevumTestnet, checkoutAbi, erc20Abi, TUSD8_ADDRESS, TUSD8_DECIMALS } from "@aevum-kit/aevum";
import { privateKeyToAccount } from "viem/accounts";
import { runOnce } from "./agent";
import { policyFromEnv } from "./policy";
import { loadAudit, loadInvoices, loadState } from "./store";

const cmd = process.argv[2] ?? "run";

async function status(): Promise<void> {
  const policy = policyFromEnv(process.env);
  const rpcUrl = process.env.RPC_URL?.trim() || aevumTestnet.rpcUrls.default.http[0];
  const checkout = process.env.CHECKOUT_ADDRESS?.trim();
  const rawKey = process.env.AGENT_PRIVATE_KEY?.trim();
  const client = createPublicClient({ transport: http(rpcUrl) });
  const chainId = await client.getChainId();
  console.log(`AgentPay status — chain ${chainId} (${rpcUrl})`);
  console.log(`  policy: max/payment ${policy.maxPerPayment} tUSD8, daily budget ${policy.dailyBudget} tUSD8`);
  console.log(`  allowlist: ${policy.allowedMerchants.join(", ") || "(none — set ALLOWED_MERCHANTS)"}`);
  console.log(`  checkout: ${checkout ?? "(not set)"}`);
  if (rawKey) {
    const account = privateKeyToAccount((rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`) as `0x${string}`);
    const gas = await client.getBalance({ address: account.address });
    const token = checkout
      ? ((await client.readContract({ address: checkout as `0x${string}`, abi: checkoutAbi, functionName: "token" })) as `0x${string}`)
      : TUSD8_ADDRESS;
    const bal = (await client.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [account.address] })) as bigint;
    console.log(`  agent: ${account.address}`);
    console.log(`  gas: ${formatUnits(gas, 18)} tQDAY, tUSD8: ${formatUnits(bal, TUSD8_DECIMALS)}`);
  } else {
    console.log("  agent: (no AGENT_PRIVATE_KEY in agent/.env)");
  }
  const invoices = loadInvoices();
  console.log(`  invoices: ${invoices.filter((i) => i.status === "pending").length} pending, ${invoices.filter((i) => i.status === "paid").length} paid, ${invoices.filter((i) => i.status === "skipped").length} skipped`);
  for (const inv of invoices) {
    console.log(`    ${inv.id} ${inv.service} — ${inv.amount} tUSD8 — ${inv.status}${inv.txHash ? ` — ${inv.txHash}` : ""}${inv.decision ? ` — ${inv.decision}` : ""}`);
  }
  const state = loadState();
  console.log(`  spent by day: ${JSON.stringify(state.spentByDay)}`);
  const audit = loadAudit();
  console.log(`  audit entries: ${audit.length}`);
}

if (cmd === "status") {
  await status();
} else if (cmd === "run") {
  const result = await runOnce(process.env);
  console.log(`Agent run done on chain ${result.chainId}: ${result.paid.length} paid, ${result.skipped.length} skipped.`);
  console.log(`  agent ${result.agent} — tUSD8 ${result.tusd8Balance}, gas ${result.gasBalance} tQDAY, spent today ${result.spentToday} tUSD8`);
  for (const s of result.skipped) console.log(`  skipped ${s.invoice.id}: ${s.reason}`);
} else if (cmd === "watch") {
  const intervalS = Number(process.env.AGENT_INTERVAL_S ?? 60);
  console.log(`AgentPay watch: a pass every ${intervalS}s. Ctrl-C to stop.`);
  for (;;) {
    try {
      const result = await runOnce(process.env);
      console.log(`[${new Date().toISOString()}] ${result.paid.length} paid, ${result.skipped.length} skipped.`);
    } catch (e) {
      console.error(`[${new Date().toISOString()}] run failed:`, e instanceof Error ? e.message : e);
    }
    await new Promise((r) => setTimeout(r, intervalS * 1000));
  }
} else {
  console.error(`Unknown command: ${cmd}. Use run, status, or watch.`);
  process.exit(1);
}
