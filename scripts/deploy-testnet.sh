#!/usr/bin/env bash
# Deploy AgentPay's Checkout to the REAL Aevum testnet (chain 44005).
#
# Uses the agent wallet as deployer (it is a fresh TESTNET-ONLY wallet; the
# key lives in .secrets/agent.json, mode 600, and is never committed).
# The merchant (who receives payments) is the services-provider wallet.
#
# Prerequisites: the agent wallet must hold tQDAY for gas. Fund it first:
#   - QDay Discord: /faucet 0x4A36de4D32fDAC29f7C0DAC8aDe33Fe6A5Ef7c77
#     (1 tQDAY + 5 tUSD8, once per Discord account/address)
#   - Web faucet https://faucet.qday.info (5 tQDAY, for gas)
#
# Usage: ./scripts/deploy-testnet.sh
# Output: the Checkout address, saved to contracts/aevum-deployment.json
#         (also printed so you can put it in agent/.env and web/.env.local).
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.foundry/bin:$PATH"

AGENT_JSON=".secrets/agent.json"
[ -f "$AGENT_JSON" ] || { echo "Missing $AGENT_JSON"; exit 1; }
AGENT_KEY=$(python3 -c "import json; print(json.load(open('$AGENT_JSON'))['data'][0]['private_key'])")
AGENT_ADDR=$(python3 -c "import json; print(json.load(open('$AGENT_JSON'))['data'][0]['address'])")
MERCHANT="0x764af90636dB4E67EAB4D70f7BB932D0faF4E4Ba"

echo "agent:    $AGENT_ADDR"
echo "merchant: $MERCHANT"
echo "gas:      $(cast balance "$AGENT_ADDR" --rpc-url https://rpc-test.qday.info) wei"
echo "tUSD8:    $(cast call 0x456569838f1d43009A91ebA4263147Afd7233483 'balanceOf(address)(uint256)' "$AGENT_ADDR" --rpc-url https://rpc-test.qday.info) base units"

cd contracts
MERCHANT="$MERCHANT" forge script script/Deploy.s.sol \
  --rpc-url https://rpc-test.qday.info \
  --broadcast --legacy --private-key "$AGENT_KEY"
cd ..

CHECKOUT=$(python3 -c "
import json, glob, os
fs = sorted(glob.glob('contracts/broadcast/Deploy.s.sol/44005/run-*.json'))
d = json.load(open(fs[-1]))
for tx in d['transactions']:
    if tx.get('contractName') == 'Checkout':
        print(tx['contractAddress'])
")
echo "Checkout: $CHECKOUT"
python3 -c "
import json
json.dump({'chainId': 44005, 'checkout': '$CHECKOUT', 'merchant': '$MERCHANT', 'agent': '$AGENT_ADDR', 'token': '0x456569838f1d43009A91ebA4263147Afd7233483'}, open('contracts/aevum-deployment.json', 'w'), indent=2)
"
echo "saved to contracts/aevum-deployment.json"
echo "explorer: https://explorer-test.qday.info/address/$CHECKOUT"
