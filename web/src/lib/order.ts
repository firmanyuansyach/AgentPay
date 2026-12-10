import { keccak256, toHex, type Hex } from "viem";

/**
 * The demo order. Rename it into an invoice, a ticket, a pledge… The contract only sees
 * `orderId` and `amount`; everything else lives in your app.
 */
export const demoOrder = {
  lines: [
    { label: "Sample item", amount: "1.00" },
    { label: "Service fee", amount: "0.05" },
  ],
  total: "1.05",
};

/**
 * The AgentPay service catalog — the services the agent pays for, with the
 * invoice id each one is billed under (see agent/data/invoices.json). The
 * order id for a service is keccak256 of its invoice id, the same id the
 * agent uses when it pays that invoice through Checkout, so a checkout
 * payment and an agent payment for the same service share one order id.
 */
export const serviceCatalog = [
  { invoiceId: "inv-001", service: "API credits", detail: "1,000 calls", price: "1.00" },
  { invoiceId: "inv-002", service: "Cloud storage", detail: "10 GB / month", price: "1.50" },
  { invoiceId: "inv-003", service: "Compute", detail: "1 vCPU-hour", price: "0.75" },
  { invoiceId: "inv-004", service: "Market data feed", detail: "daily snapshot", price: "0.50" },
  { invoiceId: "inv-005", service: "AI inference", detail: "100 requests", price: "1.00" },
  { invoiceId: "inv-006", service: "Premium support", detail: "priority queue", price: "7.50" },
] as const;

/** Deterministic order id for a catalog service (same as the agent's orderIdFor). */
export function orderIdForService(invoiceId: string): Hex {
  return keccak256(toHex(invoiceId));
}

/**
 * What an order costs, decided by the app, never by the buyer's request. The relayer only
 * submits payments for exactly this amount, so nobody can make it pay gas for dust payments.
 * A catalog service costs its catalog price; anything else falls back to the demo total.
 * In your app, look the order up in your database instead.
 */
export function priceOf(orderId: Hex): string {
  const found = serviceCatalog.find((s) => orderIdForService(s.invoiceId).toLowerCase() === orderId.toLowerCase());
  return found ? found.price : demoOrder.total;
}

export function newOrderId(): Hex {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return keccak256(toHex(bytes));
}

/** Short, human-friendly label for a bytes32 order id. */
export function orderLabel(orderId: Hex): string {
  return `#${orderId.slice(2, 6).toUpperCase()}-${orderId.slice(-4).toUpperCase()}`;
}

export function short(value: string, head = 6, tail = 4): string {
  return value.length > head + tail + 1 ? `${value.slice(0, head)}…${value.slice(-tail)}` : value;
}
