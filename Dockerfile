# AgentPay — Docker image for the web app + agent.
#
# Build (from the repo root):
#   docker build -t agentpay .
#
# Run (the app needs a deployed Checkout + an agent key to enable "Run agent"):
#   docker run --rm -p 3000:3000 \
#     -e NEXT_PUBLIC_NETWORKS=aevum \
#     -e NEXT_PUBLIC_CHECKOUT_AEVUM=0xYourCheckoutAddress \
#     -e NEXT_PUBLIC_DEPLOY_BLOCK_AEVUM=0 \
#     -e AGENT_PRIVATE_KEY=0xYourTestAgentKey \
#     -e CHECKOUT_ADDRESS=0xYourCheckoutAddress \
#     -e ALLOWED_MERCHANTS=0xYourMerchantAddress \
#     -v agentpay-data:/app/agent/data \
#     agentpay
#
# Then open http://localhost:3000. The agent's invoice queue lives in
# agent/data/; the volume keeps its state across runs. To run the agent
# inside the container: docker exec <container> pnpm agent:run
#
# NOTE: use a fresh TESTNET-ONLY wallet for AGENT_PRIVATE_KEY. It holds only
# testnet tQDAY/tUSD8 from the faucet. Never use a key that holds real funds.
# This image was authored during the Aevum Builder Challenge build window; it
# was not built in the hackathon VM (no Docker there), so build it once
# locally before relying on it.

FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.8.1 --activate
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/aevum/package.json packages/aevum/package.json
COPY web/package.json web/package.json
COPY examples/package.json examples/package.json
COPY agent/package.json agent/package.json
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter web build

FROM node:22-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production
RUN corepack enable && corepack prepare pnpm@10.8.1 --activate
COPY --from=build /app /app
VOLUME ["/app/agent/data"]
EXPOSE 3000
CMD ["pnpm", "--filter", "web", "start"]
