#!/usr/bin/env node
// MCP stdio server wrapping the Korea Data x402 API: one tool per OpenAPI path.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const ORIGIN = (process.env.KOREADATA_API_ORIGIN || "https://koreadata-api.pages.dev").replace(/\/$/, "");
const KEY = process.env.X402_PRIVATE_KEY || "";
const NETWORK = process.env.X402_NETWORK || "eip155:8453";

export const toolName = (p) => p.replace(/^\/v\d+\//, "").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "").toLowerCase();

async function payFetch() {
  if (!KEY) return null;
  const [{ wrapFetchWithPaymentFromConfig }, { ExactEvmScheme }, { privateKeyToAccount }] = await Promise.all([
    import("@x402/fetch"), import("@x402/evm"), import("viem/accounts")]);
  const account = privateKeyToAccount(KEY.startsWith("0x") ? KEY : "0x" + KEY);
  return wrapFetchWithPaymentFromConfig(fetch, { schemes: [{ network: NETWORK, client: new ExactEvmScheme(account) }] });
}

function paymentNotice(body) {
  const a = (body && body.accepts && body.accepts[0]) || {};
  const amt = a.amount ?? a.maxAmountRequired;
  return { payment_required: true,
    price_usdc: amt != null ? Number(amt) / 1e6 : undefined, network: a.network, asset: a.asset, payTo: a.payTo,
    how_to_pay: "Set X402_PRIVATE_KEY (your own Base wallet holding USDC) in this MCP server's environment to pay automatically via x402. No charge if the upstream call fails.",
    x402: body };
}

const res = await fetch(ORIGIN + "/openapi.json");
if (!res.ok) throw new Error("openapi fetch failed: " + res.status);
const spec = await res.json();
const pf = await payFetch();
const server = new McpServer({ name: "korea-data-x402", version: "1.0.0" });

for (const [path, ops] of Object.entries(spec.paths || {})) {
  const op = ops.get; if (!op) continue;
  const shape = {};
  for (const p of op.parameters || []) if (p.in === "query") {
    const s = z.string().describe(p.description || p.name);
    shape[p.name] = p.required ? s : s.optional();
  }
  server.tool(toolName(path), (op.summary || path).slice(0, 1000) + " (paid via x402, USDC on Base)", shape, async (args) => {
    const url = ORIGIN + path + "?" + new URLSearchParams(Object.entries(args).filter(([, v]) => v != null));
    try {
      const r = await (pf || fetch)(url);
      const text = await r.text();
      let body; try { body = JSON.parse(text); } catch { body = text; }
      if (r.status === 402) return { content: [{ type: "text", text: JSON.stringify(paymentNotice(body), null, 2) }], isError: !pf ? false : true };
      return { content: [{ type: "text", text: typeof body === "string" ? body : JSON.stringify(body, null, 2) }], isError: !r.ok };
    } catch (e) {
      return { content: [{ type: "text", text: "request failed: " + String(e && e.message || e).replace(/0x[0-9a-fA-F]{64}/g, "0x***") }], isError: true };
    }
  });
}
await server.connect(new StdioServerTransport());
