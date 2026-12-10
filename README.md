# AgentPay — an autonomous AI payment agent on Aevum

**Aevum Builder Challenge #1 (QDay / DoraHacks).** AgentPay is a stablecoin
payment app where an **AI agent autonomously pays for goods and services**
with tUSD8 on the QDay Aevum testnet — under a transparent, auditable
spending policy. No human clicks "pay": the agent reads its invoice queue,
checks every invoice against its policy, pays the ones that pass, and logs
every decision with its reason.

- **Agent wallet:** `0x4A36de4D32fDAC29f7C0DAC8aDe33Fe6A5Ef7c77` (fresh testnet-only wallet)
- **Merchant (services provider):** `0x764af90636dB4E67EAB4D70f7BB932D0faF4E4Ba`
- **Payment contract (Checkout):** deployed on Aevum testnet — see [On-chain proof](#on-chain-proof)
- **Network:** QDay Aevum testnet, chain `44005`, RPC `https://rpc-test.qday.info`,
  explorer `https://explorer-test.qday.info`
- **Stablecoin:** tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483` (6 decimals, USDC-style)

## How it works

```
services (invoices) ──▶ AgentPay agent ──▶ policy check ──▶ pay on Aevum
   agent/data/            agent/src/          max/payment · daily
   invoices.json          runOnce()           budget · allowlist
                                              │
                                              ▼
                                    Checkout.pay(orderId, amount)
                                              │
                                              ▼
                                   tUSD8 ──▶ merchant
                                   Paid(orderId, payer, amount) event = receipt
```

**The agent (the original work in this repo).** `agent/` is a policy-driven
autonomous loop:

1. It reads its invoice queue (`agent/data/invoices.json`) — services it owes
   for, e.g. API credits, storage, compute, a data feed, AI inference.
2. For each pending, due invoice it runs a **pure policy check**
   (`agent/src/policy.ts`, no network, no signing, fully auditable):
   - amount ≤ per-payment cap (5 tUSD8),
   - merchant is on the allowlist,
   - paying it stays within the daily budget (5 tUSD8/day),
   - the agent actually holds enough tUSD8.
3. Invoices that pass are paid on-chain: the agent approves the exact amount,
   then calls `Checkout.pay(orderId, amount)`. The tUSD8 moves straight to
   the merchant and the `Paid` event is the receipt.
4. Every decision — pay or skip, with the reason — is appended to an audit
   trail (`agent/data/audit.jsonl`) and shown in the web dashboard. An invoice
   that breaks the policy is **skipped, not paid**: the demo queue contains a
   7.50 tUSD8 invoice that the agent refuses because it exceeds the 5 tUSD8
   per-payment cap.

**The payment primitive.** Payments settle through the starter kit's
`Checkout` contract (`contracts/src/Checkout.sol`): one payment per order id,
money straight to the merchant, `Paid` event as receipt. It supports both
modes the kit documents — standard (`approve` + `pay`, the agent's mode) and
gasless (`payWithAuthorization`, EIP-3009 signed transfers, used by the web
checkout so a human buyer needs no tQDAY). The contract is unchanged from the
kit; the agent and the app around it are the new work.

**The web app.** `web/` (Next.js) is the agent's dashboard: the agent wallet
and its tQDAY/tUSD8 balances, the policy and today's spend, the invoice queue
with live status, a "Run agent" button, the decision audit trail, plus the
kit's checkout (manual/gasless payment), receipts, and on-chain activity feed.
It is a rebrand of the starter kit's app around the agent.

**ERC-8004 / account abstraction.** The challenge lists these as part of
Aevum's infrastructure. This build does not ship a custom ERC-8004 registry
or an ERC-4337 bundler (the kit notes there is no officially supported
bundler/paymaster, and a normal wallet + tUSD8 is enough). The agent's
identity and its spending policy are the trust layer instead: the agent wallet
is a dedicated, single-purpose wallet, and its policy (caps, budget,
allowlist) is public in `agent/src/policy.ts` and enforced on every run. A
future step is to publish that policy on-chain as a registry the agent
commits to.

## Quickstart

You need Node 22+, pnpm 10, and Foundry. Everything is testnet-only; no real
money is involved anywhere.

```bash
git clone <this repo>
cd agentpay
pnpm install            # JS packages (Solidity libs are vendored in contracts/lib/)
make check              # build contracts, unit tests, fork tests, typecheck
```

### Try it on a local copy of Aevum (no funds needed)

```bash
# terminal 1: local fork of Aevum testnet on 127.0.0.1:8555 (chain 440050)
make fork

# terminal 2: deploy Checkout and fund the agent wallet on the fork
make deploy-fork                      # prints the Checkout address
make deal TO=0x4A36de4D32fDAC29f7C0DAC8aDe33Fe6A5Ef7c77 AMOUNT=100

cp agent/.env.example agent/.env     # set CHECKOUT_ADDRESS, AGENT_PRIVATE_KEY
cp web/.env.example web/.env.local   # set NEXT_PUBLIC_CHECKOUT_FORK
make dev                              # http://localhost:3000
```

Then run the agent:

```bash
pnpm agent:run        # one autonomous pass over the invoice queue
pnpm agent:status     # wallet, balances, policy, invoice queue
pnpm agent:watch      # a pass every 60s (AGENT_INTERVAL_S to change)
```

On the fork the agent pays 5 invoices totalling 4.75 tUSD8 and skips the
7.50 tUSD8 one (over the per-payment cap). The merchant receives exactly
4.75 tUSD8 and nothing stays in the contract. Verified 2026-12-10 on a
local fork (chain 440050, Checkout
`0xed601220c2303fbea0a7836be23f7779b062d03b`); these tx hashes are on the
fork only, not on the public testnet explorer:

- inv-001 (1.00 tUSD8) — `0x83d8334a8a15ba3ddb6228ff4d85d886f3f8ff81c701553a8ade446df3610407`
- inv-002 (1.50 tUSD8) — `0x5e074070a15d9553f21150d509d6e155a49616fc3bd905548bfa029ee59900fa`
- inv-003 (0.75 tUSD8) — `0x1d4612f31f2998f73b9510ec316cbec730f8dd605be2a7b2aab1cf75dfe89442`
- inv-004 (0.50 tUSD8) — `0xb8398874fbcfb260499aea947a93f72eb13cdd9391ea2ef452cd2c61cf17a60c`
- inv-005 (1.00 tUSD8) — `0x5f5f958c9565f5ff4163b62ee1dd3a8e020ac3e4d5e3bb47709f5aae176602b9`

A second run pays nothing more (all five are already paid on-chain; the
agent re-checks `paidInvoices` before spending), proving idempotency.

### Run it on the real Aevum testnet

1. Fund the agent wallet from the QDay Discord faucet: join the
   [QDay Discord](https://discord.gg/bYPhjmrSfK), react ✅ in `#verify`,
   then `/faucet 0x4A36de4D32fDAC29f7C0DAC8aDe33Fe6A5Ef7c77`
   (1 tQDAY + 5 tUSD8). The web faucet at https://faucet.qday.info gives
   5 tQDAY for gas.
2. Deploy the payment contract (the agent wallet is the deployer; the
   merchant receives the payments):
   ```bash
   export AGENT_KEY=$(python3 -c "import json; print(json.load(open('.secrets/agent.json'))['data'][0]['private_key'])")
   MERCHANT=0x764af90636dB4E67EAB4D70f7BB932D0faF4E4Ba \
     forge script contracts/script/Deploy.s.sol --rpc-url https://rpc-test.qday.info \
     --broadcast --legacy --private-key $AGENT_KEY
   ```
   (Use a fresh testnet-only key. Never paste a key that holds real funds.)
3. Put the printed Checkout address in `agent/.env` (`CHECKOUT_ADDRESS`) and
   `web/.env.local` (`NEXT_PUBLIC_CHECKOUT_AEVUM`), then `pnpm agent:run`
   and check the receipts on https://explorer-test.qday.info.

## Deploy the web app

**Docker** (recommended — the repo ships a `Dockerfile`):

```bash
docker build -t agentpay .
docker run --rm -p 3000:3000 \
  -e NEXT_PUBLIC_NETWORKS=aevum \
  -e NEXT_PUBLIC_CHECKOUT_AEVUM=0xYourCheckoutAddress \
  -e CHECKOUT_ADDRESS=0xYourCheckoutAddress \
  -e AGENT_PRIVATE_KEY=0xYourTestAgentKey \
  -e ALLOWED_MERCHANTS=0xYourMerchantAddress \
  -v agentpay-data:/app/agent/data \
  agentpay
```

**Vercel:** import the repo, set **Root Directory** to `web`, add
`NEXT_PUBLIC_NETWORKS=aevum` and `NEXT_PUBLIC_CHECKOUT_AEVUM`, deploy.
Add `RELAYER_PRIVATE_KEY` (a fresh test wallet) in Project Settings to turn
on gasless checkout. See the starter kit README for the full Vercel table.

## On-chain proof

> Fill in after the real-testnet run (the fork run is proven locally; the
> testnet run needs faucet funds — see "Funding" below).

| Item | Address / link |
|---|---|
| Checkout (AgentPay) on Aevum testnet | _(deployed address)_ |
| Agent wallet | `0x4A36de4D32fDAC29f7C0DAC8aDe33Fe6A5Ef7c77` |
| Merchant | `0x764af90636dB4E67EAB4D70f7BB932D0faF4E4Ba` |
| Payment txs (explorer) | _(links after the testnet run)_ |

Local fork proof (chain 440050): the agent paid inv-001…inv-005
(4.75 tUSD8 total) and skipped inv-006 (7.50 tUSD8, over cap). Merchant
balance went to 4.75 tUSD8; the contract holds 0. All 11 contract unit tests
and 3 fork tests (against the real tUSD8) pass.

### Funding

Testnet funds come only from the faucets: the Discord `/faucet` command
(1 tQDAY + 5 tUSD8) and the web faucet (5 tQDAY). Both need a browser
(the web faucet uses a captcha; the tUSD8 API needs a Trellis-email sign-in),
so they cannot be claimed from a headless VM. The agent wallet address to
fund is `0x4A36de4D32fDAC29f7C0DAC8aDe33Fe6A5Ef7c77`.

## Project layout

```
contracts/            Foundry project (Checkout payment contract + tests)
  src/Checkout.sol      pay / payWithAuthorization, Paid receipt event
  script/Deploy.s.sol   deploys to anvil, a fork, or Aevum testnet
  lib/                  forge-std + OpenZeppelin, vendored (pinned: OZ v5.4.0)
agent/                  the autonomous payment agent (the new work)
  src/policy.ts         the spending policy + pure decision function
  src/agent.ts          runOnce(): balances → decide → pay → audit
  src/store.ts          invoices / state / audit trail (JSON)
  src/cli.ts            `pnpm agent:run|status|watch`
  data/invoices.json    the service catalog / invoice queue
packages/aevum/         chain config, ABIs, EIP-3009 helpers (from the kit)
web/                    Next.js dashboard + checkout + receipts + activity
examples/               runnable TypeScript examples (from the kit)
Dockerfile              builds the web app + agent into one image
```

## Judging criteria — where each is covered

- **UX & presentation / clear demo:** the dashboard shows the agent, its
  policy, its queue and its decisions in one place; "Run agent" is one click.
- **Documentation:** this README, `web/src/app/docs`, and the agent's
  inline policy.
- **Innovation:** an agent that decides and pays by itself, with a
  transparent, auditable policy — not a manual checkout.
- **Technical quality & integration:** payments settle on Aevum testnet
  through `Checkout` (standard + gasless EIP-3009), Shanghai-safe contracts,
  1,000-block log chunking, legacy transactions.
- **Real-world utility:** autonomous stablecoin payments for services is the
  core agentic-commerce use case; the policy (caps, budget, allowlist) is
  what makes it safe to run unsupervised.
- **Safety, trust & controls:** per-payment cap, daily budget, merchant
  allowlist, exact-amount approvals, one payment per order id, full audit
  trail with reasons, dedicated testnet-only wallet.
- **Ecosystem contribution:** MIT licensed, built on the official starter
  kit, reusable agent + policy pattern for any Aevum service.

## Credits

Based on the **Aevum Starter Kit** (MIT, © 2026 PQA Labs) —
https://github.com/qday-io/aevum-starter-kit — the payment contract, chain
config, and web app shell come from the kit; the autonomous agent
(`agent/`), the invoice catalog, the policy, and the dashboard rebrand are
original work built during the challenge window. Third-party licenses are in
`NOTICE.md`.
