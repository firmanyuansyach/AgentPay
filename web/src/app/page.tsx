"use client";

import { links, TUSD8_ADDRESS, erc20Abi, txUrl } from "@aevum-kit/aevum";
import { formatEther, formatUnits } from "viem";
import { useAccount, useBalance, useBytecode, useReadContract, useWatchAsset } from "wagmi";
import { useCallback, useEffect, useState } from "react";
import { CheckIcon, CrossIcon, WarnIcon } from "@/components/Icons";
import { useToken } from "@/components/useToken";
import { AGENT_ADDRESS, type AgentStateResponse } from "@/lib/agent";
import { useNetwork } from "@/lib/network";
import { short } from "@/lib/order";

type Status = "ok" | "warn" | "bad" | "idle";
interface Check {
  title: string;
  status: Status;
  value: string;
  detail: string;
  action?: { label: string; href?: string; onClick?: () => void };
}

const DISCORD_FAUCET = "Verify in the QDay Discord, then run /faucet <your address> (1 tQDAY + 5 tUSD8, once). Docs › Get test tokens has the steps.";

// Shown on a fork, where balances surprise people: they are the real testnet balances.
const FORK_COPY = "Copied from Aevum testnet when the fork started. Spending it here doesn't touch the real testnet.";

const todayKey = () => new Date().toISOString().slice(0, 10);

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "UTC" });

interface RunResult {
  paid: number;
  skipped: number;
  agent: string;
  chainId: number;
  tusd8Balance: string;
  gasBalance: string;
  spentToday: string;
}

export default function AgentPage() {
  const { net, select } = useNetwork();
  const appChain = net.chain;
  const chainMode = net.key;
  const checkoutAddress = net.checkout;
  const { address, isConnected, chainId, connector } = useAccount();
  const onChain = isConnected && chainId === appChain.id;
  const token = useToken();

  // --- the agent's own balances, read on-chain for its address ---
  const agentGas = useBalance({ address: AGENT_ADDRESS, chainId: appChain.id });
  const agentToken = useReadContract({
    address: token.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [AGENT_ADDRESS],
    chainId: appChain.id,
    query: { enabled: Boolean(token.address) },
  });

  // --- the agent's state: invoices, daily spend, audit trail ---
  const [data, setData] = useState<AgentStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/agent/state");
      if (!res.ok) throw new Error(`State endpoint returned ${res.status}`);
      setData((await res.json()) as AgentStateResponse);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Couldn't load the agent state.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  // --- run the agent once, on this server ---
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const runAgent = async () => {
    setRunning(true);
    setRunResult(null);
    setRunError(null);
    try {
      const res = await fetch("/api/agent/run", { method: "POST" });
      const body = (await res.json()) as RunResult & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Agent run failed (${res.status})`);
      setRunResult(body);
      await load();
    } catch (e) {
      setRunError(e instanceof Error ? e.message : "The agent run failed.");
    } finally {
      setRunning(false);
    }
  };

  const invoices = data?.invoices ?? [];
  const audit = data?.audit ?? [];
  const policy = data?.policy;
  const paidCount = invoices.filter((i) => i.status === "paid").length;
  const pendingCount = invoices.filter((i) => i.status === "pending").length;
  const spentTodayRaw = data?.state.spentByDay[todayKey()] ?? "0";
  const spentToday = formatUnits(BigInt(spentTodayRaw), 6);
  const budget = policy?.dailyBudget ?? "5";
  const budgetPct = Math.min(100, (Number(spentToday) / Number(budget)) * 100 || 0);
  const totalPaid = invoices.filter((i) => i.status === "paid").reduce((sum, i) => sum + Number(i.amount), 0);

  // --- compact setup checks (your wallet, network, balances, Checkout) ---
  const gas = useBalance({ address, chainId: appChain.id, query: { enabled: onChain } });
  const tokenBal = useReadContract({
    address: token.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: appChain.id,
    query: { enabled: onChain && Boolean(token.address) },
  });
  const code = useBytecode({ address: checkoutAddress, chainId: appChain.id, query: { enabled: Boolean(checkoutAddress) } });

  // Wallets don't list tokens on custom networks by themselves. This asks the wallet to show it
  // on the network it is on now (the app's network, since the button only shows when onChain).
  const { watchAsset } = useWatchAsset();
  const addToken =
    onChain && token.address
      ? {
          label: `Add ${token.symbol} to wallet`,
          onClick: () =>
            watchAsset({ type: "ERC20", options: { address: token.address!, symbol: token.symbol, decimals: token.decimals } }),
        }
      : undefined;

  const gasValue = gas.data?.value;
  const tokenValue = tokenBal.data;

  const checks: Check[] = [
    isConnected
      ? { title: "Wallet connected", status: "ok", value: short(address ?? ""), detail: `${connector?.name ?? "Wallet"} is connected.` }
      : { title: "Wallet connected", status: "bad", value: "not connected", detail: "Connect MetaMask, Rabby or any browser wallet with the button at the top right." },
    !isConnected
      ? { title: "Network", status: "idle", value: "—", detail: `Needs ${appChain.name} (${appChain.id}).` }
      : onChain
        ? { title: "Network", status: "ok", value: `chain ${appChain.id}`, detail: `Connected to ${appChain.rpcUrls.default.http[0]}.` }
        : {
            title: "Network",
            status: "bad",
            value: `chain ${chainId}`,
            detail: `Switch to ${appChain.name} (${appChain.id}). Your wallet will offer to add it.`,
            action: { label: "Switch network", onClick: () => select(net.key) },
          },
    !onChain || gasValue === undefined
      ? { title: `Gas (${appChain.nativeCurrency.symbol})`, status: "idle", value: "—", detail: "Pays for transactions. Gasless checkout doesn't need it." }
      : gasValue > 0n
        ? { title: `Gas (${appChain.nativeCurrency.symbol})`, status: "ok", value: `${Number(formatEther(gasValue)).toFixed(4)} ${appChain.nativeCurrency.symbol}`, detail: chainMode === "fork" ? FORK_COPY : "1 tQDAY covers hundreds of contract calls at 1 gwei." }
        : chainMode === "aevum"
          ? { title: "Gas (tQDAY)", status: "warn", value: "0 tQDAY", detail: DISCORD_FAUCET, action: { label: "Open web faucet", href: links.faucetWeb } }
          : { title: "Gas", status: "warn", value: "0", detail: chainMode === "fork" ? "Give yourself tQDAY and tUSD8 with `make deal TO=<address>`." : "Import one of anvil's default accounts into your wallet (local chain only)." },
    !onChain || tokenValue === undefined
      ? { title: `${token.symbol} balance`, status: "idle", value: "—", detail: "The stablecoin the checkout uses (6 decimals)." }
      : tokenValue > 0n
        ? { title: `${token.symbol} balance`, status: "ok", value: `${formatUnits(tokenValue, token.decimals)} ${token.symbol}`, detail: chainMode === "fork" ? "Ready to pay. Also copied from Aevum testnet." : "Ready to pay.", action: addToken }
        : chainMode === "aevum"
          ? { title: "tUSD8 balance", status: "warn", value: "0 tUSD8", detail: DISCORD_FAUCET, action: addToken }
          : { title: `${token.symbol} balance`, status: "warn", value: "0", detail: chainMode === "fork" ? "On a fork, give yourself tUSD8 with `make deal TO=<address>`." : "MockUSD8 lets anyone mint: `make mint TO=<address>`.", action: addToken },
    !checkoutAddress
      ? { title: "Checkout contract", status: "warn", value: "not set", detail: chainMode === "aevum" ? "Deploy it with `make deploy-aevum`, then set NEXT_PUBLIC_CHECKOUT_AEVUM in web/.env.local." : chainMode === "fork" ? "Deploy it with `make deploy-fork`, then set NEXT_PUBLIC_CHECKOUT_FORK in web/.env.local." : "Deploy it with `make deploy-local`, then set NEXT_PUBLIC_CHECKOUT_LOCAL in web/.env.local." }
      : code.isLoading
        ? { title: "Checkout contract", status: "idle", value: short(checkoutAddress), detail: "Looking it up…" }
        : code.data && code.data !== "0x"
          ? { title: "Checkout contract", status: "ok", value: short(checkoutAddress), detail: "Deployed and reachable." }
          : { title: "Checkout contract", status: "bad", value: short(checkoutAddress), detail: `No contract at this address on ${appChain.name}. Check the address in web/.env.local.` },
  ];

  const passed = checks.filter((c) => c.status === "ok").length;

  return (
    <main className="shell">
      <section className="page-head">
        <div>
          <p className="eyebrow">AgentPay · QDay Aevum testnet</p>
          <h1>Your invoices pay themselves.</h1>
          <p className="lede">
            AgentPay is an autonomous payment agent: it reads the invoice queue, checks every invoice against a public spending policy,
            and pays the ones that pass in tUSD8 through the Checkout contract. Every decision is recorded, every payment is on-chain.
          </p>
        </div>
        <div className="score" aria-live="polite">
          <span className="score-num">
            {paidCount}
            <small> / {invoices.length}</small>
          </span>
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text-muted)" }}>
            invoices paid · {totalPaid.toFixed(2)} tUSD8 · {pendingCount} pending
          </span>
        </div>
      </section>

      <section className="grid-2" aria-label="Agent status" style={{ marginTop: 24 }}>
        <div className="card">
          <h2>Agent</h2>
          <p className="sub">
            The autonomous payer. Its balances are read on-chain for {appChain.name} ({appChain.id}).
          </p>
          <dl className="kv">
            <dt>Agent wallet</dt>
            <dd className="mono">{short(AGENT_ADDRESS, 10, 8)}</dd>
            <dt>Gas ({appChain.nativeCurrency.symbol})</dt>
            <dd>
              {agentGas.data ? `${Number(formatEther(agentGas.data.value)).toFixed(4)} ${appChain.nativeCurrency.symbol}` : "—"}
            </dd>
            <dt>tUSD8 balance</dt>
            <dd>
              {agentToken.data !== undefined ? `${formatUnits(agentToken.data, token.decimals)} ${token.symbol}` : "—"}
            </dd>
            <dt>Spent today</dt>
            <dd>
              {spentToday} / {budget} tUSD8
            </dd>
            <dt>Last run</dt>
            <dd>{data?.state.lastRun ? `${fmtDate(data.state.lastRun)} ${fmtTime(data.state.lastRun)} UTC` : "never"}</dd>
          </dl>
          <div className="progress" role="progressbar" aria-valuenow={Math.round(budgetPct)} aria-valuemin={0} aria-valuemax={100} style={{ marginTop: 14 }}>
            <span style={{ width: `${budgetPct}%` }} />
          </div>
          <p className="fine" style={{ marginTop: 8 }}>
            Daily budget usage{data?.state.lastRunSummary ? ` · last run: ${data.state.lastRunSummary}` : ""}
          </p>
          <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
            <button type="button" className="btn" disabled={running} onClick={() => void runAgent()}>
              {running ? "Running…" : "Run agent"}
            </button>
            <button type="button" className="btn secondary" disabled={loading} onClick={() => void load()}>
              Refresh
            </button>
          </div>
          {runResult && (
            <div className="notice good" role="status" style={{ marginTop: 16 }}>
              <strong>
                Run done on chain {runResult.chainId}: {runResult.paid} paid, {runResult.skipped} skipped.
              </strong>
              <span>
                Spent today {runResult.spentToday} tUSD8 · balances now {runResult.tusd8Balance} tUSD8, {runResult.gasBalance} tQDAY.
              </span>
            </div>
          )}
          {runError && (
            <div className="notice warn" role="alert" style={{ marginTop: 16 }}>
              <strong>Agent run didn&apos;t happen.</strong>
              <span>{runError}</span>
            </div>
          )}
          {loadError && (
            <div className="notice bad" role="alert" style={{ marginTop: 16 }}>
              <strong>Couldn&apos;t load the agent state.</strong>
              <span>{loadError}</span>
            </div>
          )}
        </div>

        <div className="card">
          <h2>Spending policy</h2>
          <p className="sub">The rules the agent must obey before it pays. Public, and checked for every invoice.</p>
          <dl className="kv">
            <dt>Per-payment cap</dt>
            <dd>{policy?.maxPerPayment ?? "5"} tUSD8</dd>
            <dt>Daily budget</dt>
            <dd>{policy?.dailyBudget ?? "5"} tUSD8</dd>
            <dt>Allowlist</dt>
            <dd className="mono">{policy?.allowedMerchants.map((m) => short(m, 10, 8)).join(", ") ?? "—"}</dd>
            <dt>Merchant</dt>
            <dd className="mono">{data ? short(data.merchantAddress, 10, 8) : "—"}</dd>
          </dl>
          <ul>
            <li>Only invoices that are due.</li>
            <li>Only amounts at or under the per-payment cap.</li>
            <li>Only the allowlisted merchant — nobody else can be paid.</li>
            <li>Never more than the daily budget, and never more than the invoice amount.</li>
            <li>Every decision — pay or skip, with the reason — is written to the audit trail below.</li>
          </ul>
          <p className="fine">
            The policy lives in <code>agent/src/policy.ts</code>; the run logic in <code>agent/src/agent.ts</code>.{" "}
            <a href="/docs#agentpay">How AgentPay works →</a>
          </p>
        </div>
      </section>

      <section className="card" aria-label="Invoice queue" style={{ marginTop: 20 }}>
        <h2>Invoice queue</h2>
        <p className="sub">Services billed by Aevum Services, paid in tUSD8 to the merchant. {loading ? "Loading…" : `${invoices.length} invoices.`}</p>
        {invoices.length === 0 && !loading ? (
          <p className="empty">No invoices yet. The agent writes its queue to agent/data/invoices.json.</p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Service</th>
                  <th className="right">Amount</th>
                  <th>Due</th>
                  <th>Status</th>
                  <th>Receipt / decision</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td>
                      {inv.service}
                      <br />
                      <span className="fine mono">{inv.id}</span>
                    </td>
                    <td className="right mono">{inv.amount} tUSD8</td>
                    <td>{fmtDate(inv.dueAt)}</td>
                    <td>
                      <span className={`status-pill ${inv.status === "paid" ? "good" : "warn"}`}>{inv.status}</span>
                    </td>
                    <td style={{ whiteSpace: "normal", minWidth: 220 }}>
                      {inv.txHash ? (
                        net.hasExplorer ? (
                          <a href={txUrl(inv.txHash)} target="_blank" rel="noreferrer">
                            {short(inv.txHash, 10, 8)} ↗
                          </a>
                        ) : (
                          <span className="mono">{short(inv.txHash, 10, 8)}</span>
                        )
                      ) : (
                        <span className="fine">no payment yet</span>
                      )}
                      {inv.decision && <div className="fine" style={{ marginTop: 4 }}>{inv.decision}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card" aria-label="Recent decisions" style={{ marginTop: 20 }}>
        <h2>Recent decisions</h2>
        <p className="sub">The audit trail — every pay and skip, with the reason. Newest first.</p>
        {audit.length === 0 ? (
          <p className="empty">No decisions recorded yet. Run the agent to fill this in.</p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>When (UTC)</th>
                  <th>Invoice</th>
                  <th>Verdict</th>
                  <th>Reason</th>
                  <th>Tx</th>
                </tr>
              </thead>
              <tbody>
                {[...audit].reverse().slice(0, 10).map((a, i) => (
                  <tr key={`${a.at}-${a.invoiceId}-${i}`}>
                    <td className="mono">
                      {fmtDate(a.at)} {fmtTime(a.at)}
                    </td>
                    <td className="mono">{a.invoiceId}</td>
                    <td>
                      <span className={`status-pill ${a.verdict === "pay" ? "good" : "warn"}`}>{a.verdict}</span>
                    </td>
                    <td style={{ whiteSpace: "normal", minWidth: 240 }}>{a.reason}</td>
                    <td>
                      {a.txHash ? (
                        net.hasExplorer ? (
                          <a href={txUrl(a.txHash)} target="_blank" rel="noreferrer">
                            {short(a.txHash, 10, 8)} ↗
                          </a>
                        ) : (
                          <span className="mono">{short(a.txHash, 10, 8)}</span>
                        )
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="grid-2" aria-label="Setup" style={{ marginTop: 20 }}>
        <div className="card flush">
          <div style={{ padding: "22px 22px 0" }}>
            <h2>Setup</h2>
            <p className="sub">
              Your wallet and this deployment, in brief — {passed} / {checks.length} ready. The agent runs on its own wallet above; this
              is for you to pay or check out as a human.
            </p>
          </div>
          {checks.map((c) => (
            <div className="check" key={c.title}>
              <div className={`chip ${c.status}`}>
                {c.status === "ok" ? <CheckIcon /> : c.status === "bad" ? <CrossIcon /> : c.status === "warn" ? <WarnIcon /> : null}
              </div>
              <div className="check-body">
                <div className="check-top">
                  <span className="check-title">{c.title}</span>
                  <span className={`check-value ${c.status === "warn" ? "warn" : c.status === "bad" ? "bad" : ""}`}>{c.value}</span>
                </div>
                <p className="check-detail">{c.detail}</p>
                {c.action && (
                  <div className="check-action">
                    {c.action.href ? (
                      <a className="btn small" href={c.action.href} target="_blank" rel="noreferrer">
                        {c.action.label}
                      </a>
                    ) : (
                      <button type="button" className="btn small" onClick={c.action.onClick}>
                        {c.action.label}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="card">
          <h2>Network details</h2>
          <p className="sub">
            Already set in <code>packages/aevum/src/chain.ts</code>.
            {chainMode === "fork" && " Balances start as a copy of Aevum testnet; what you spend here stays on your machine."}
          </p>
          <dl className="kv">
            <dt>Name</dt>
            <dd>{appChain.name}</dd>
            <dt>Chain ID</dt>
            <dd>{appChain.id}</dd>
            <dt>RPC</dt>
            <dd>{appChain.rpcUrls.default.http[0]}</dd>
            <dt>Explorer</dt>
            <dd>{net.hasExplorer ? links.explorer.replace("https://", "") : "none (local chain)"}</dd>
            <dt>tUSD8</dt>
            <dd>{chainMode === "local" ? "MockUSD8 (local)" : `${short(TUSD8_ADDRESS)} · 6 dec`}</dd>
            <dt>EVM</dt>
            <dd>shanghai</dd>
          </dl>
          {isConnected && !onChain && (
            <button type="button" className="btn secondary block" style={{ marginTop: 16 }} onClick={() => select(net.key)}>
              Add {appChain.name} to wallet
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
