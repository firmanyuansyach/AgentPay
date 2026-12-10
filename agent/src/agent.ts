/**
 * AgentPay agent — one autonomous pass over the invoice queue.
 *
 * The agent is a policy-driven loop, not a black box:
 *   1. Read balances (tQDAY for gas, tUSD8 for payments).
 *   2. For every pending, due invoice, run the pure policy check (policy.ts).
 *   3. Pay the ones that pass: approve the exact amount, then call
 *      Checkout.pay(orderId, amount). Each payment is one on-chain tUSD8
 *      transfer to the merchant, with a Paid event as the receipt.
 *   4. Record every decision (pay or skip, with the reason) in the audit
 *      trail and persist the invoice + daily-spend state.
 *
 * The agent never pays more than the invoice amount, never pays a merchant
 * outside the allowlist, and never exceeds its daily budget. It holds only
 * testnet funds from the faucet.
 */
import { createPublicClient, createWalletClient, formatUnits, http, keccak256, parseUnits, toHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { aevumFork, aevumTestnet, checkoutAbi, erc20Abi, TUSD8_ADDRESS, TUSD8_DECIMALS, txUrl } from "@aevum-kit/aevum";
import { decide, policyFromEnv, type Invoice, type Policy } from "./policy";
import { appendAudit, dayKey, loadInvoices, loadState, saveInvoices, saveState } from "./store";

/** Deterministic order id for an invoice, so a re-run never double-pays it. */
export function orderIdFor(invoice: Invoice): Hex {
  return keccak256(toHex(invoice.id));
}

export interface RunResult {
  paid: { invoice: Invoice; txHash: string }[];
  skipped: { invoice: Invoice; reason: string }[];
  agent: Address;
  chainId: number;
  tusd8Balance: string;
  gasBalance: string;
  spentToday: string;
}

export async function runOnce(env: NodeJS.ProcessEnv): Promise<RunResult> {
  const policy = policyFromEnv(env);
  const rpcUrl = env.RPC_URL?.trim() || aevumTestnet.rpcUrls.default.http[0];
  const checkout = env.CHECKOUT_ADDRESS?.trim() as Address | undefined;
  if (!checkout) throw new Error("Missing CHECKOUT_ADDRESS. Deploy first (make deploy-aevum) and set it in agent/.env.");
  const rawKey = env.AGENT_PRIVATE_KEY?.trim();
  if (!rawKey) throw new Error("Missing AGENT_PRIVATE_KEY in agent/.env.");
  const key = (rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`) as Hex;
  const account = privateKeyToAccount(key);

  const probe = createPublicClient({ transport: http(rpcUrl) });
  const chainId = await probe.getChainId();
  const chain = chainId === aevumTestnet.id ? aevumTestnet : chainId === aevumFork.id ? aevumFork : { ...aevumTestnet, id: chainId };
  const client = createPublicClient({ chain, transport: http(rpcUrl) });
  const wallet = createWalletClient({ account, chain, transport: http(rpcUrl) });

  const now = new Date();
  const today = dayKey(now);
  const state = loadState();
  const spentToday = BigInt(state.spentByDay[today] ?? "0");

  const token = await client.readContract({ address: checkout, abi: checkoutAbi, functionName: "token" });
  const balance = (await client.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [account.address] })) as bigint;
  const gasBalance = await client.getBalance({ address: account.address });

  const invoices = loadInvoices();
  const paid: RunResult["paid"] = [];
  const skipped: RunResult["skipped"] = [];
  let spent = spentToday;
  // Track the balance as payments land, so a later invoice is judged against
  // what the agent actually still holds (not the balance at the start).
  let remainingBalance = balance;

  for (const invoice of invoices) {
    const decision = decide(invoice, policy, { now, spentToday: spent, balance: remainingBalance });
    if (decision.verdict === "skip") {
      skipped.push({ invoice, reason: decision.reason });
      appendAudit({ at: now.toISOString(), invoiceId: invoice.id, verdict: "skip", reason: decision.reason });
      invoice.decision = `SKIPPED: ${decision.reason}`;
      continue;
    }

    const amount = parseUnits(invoice.amount, TUSD8_DECIMALS);
    const orderId = orderIdFor(invoice);
    const alreadyPaid = await client.readContract({ address: checkout, abi: checkoutAbi, functionName: "isPaid", args: [orderId] });
    if (alreadyPaid) {
      skipped.push({ invoice, reason: "already paid on-chain" });
      appendAudit({ at: now.toISOString(), invoiceId: invoice.id, verdict: "skip", reason: "already paid on-chain" });
      invoice.status = "paid";
      invoice.decision = "SKIPPED: already paid on-chain";
      continue;
    }

    // Approve the exact amount, then pay. Two legacy (type 0) transactions,
    // the safest choice on Aevum (see the starter kit README).
    const allowance = (await client.readContract({
      address: token, abi: erc20Abi, functionName: "allowance", args: [account.address, checkout],
    })) as bigint;
    if (allowance < amount) {
      const approveHash = await wallet.writeContract({
        address: token, abi: erc20Abi, functionName: "approve", args: [checkout, amount], type: "legacy",
      });
      await client.waitForTransactionReceipt({ hash: approveHash });
    }
    const payHash = await wallet.writeContract({
      address: checkout, abi: checkoutAbi, functionName: "pay", args: [orderId, amount], type: "legacy",
    });
    const receipt = await client.waitForTransactionReceipt({ hash: payHash });
    if (receipt.status !== "success") throw new Error(`Payment for ${invoice.id} reverted in ${payHash}`);

    spent += amount;
    remainingBalance -= amount;
    invoice.status = "paid";
    invoice.txHash = payHash;
    invoice.paidAt = new Date().toISOString();
    invoice.decision = `PAID: ${decision.reason}`;
    paid.push({ invoice, txHash: payHash });
    appendAudit({ at: invoice.paidAt, invoiceId: invoice.id, verdict: "pay", reason: decision.reason, txHash: payHash });
    console.log(`  paid ${invoice.id} (${invoice.service}) ${invoice.amount} tUSD8 -> ${chainId === aevumTestnet.id ? txUrl(payHash) : payHash}`);
  }

  state.spentByDay[today] = spent.toString();
  state.lastRun = now.toISOString();
  state.lastRunSummary = `${paid.length} paid, ${skipped.length} skipped`;
  saveState(state);
  saveInvoices(invoices);

  const endBalance = (await client.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [account.address] })) as bigint;
  const endGas = await client.getBalance({ address: account.address });
  return {
    paid, skipped, agent: account.address, chainId,
    tusd8Balance: formatUnits(endBalance, TUSD8_DECIMALS),
    gasBalance: formatUnits(endGas, 18),
    spentToday: formatUnits(spent, TUSD8_DECIMALS),
  };
}

export type { Invoice, Policy };
