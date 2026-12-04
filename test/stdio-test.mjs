// Spawns the server WITHOUT a key, checks tools/list count == openapi paths and a 402 notice on call.
import { spawn } from "node:child_process";
const origin = process.env.KOREADATA_API_ORIGIN || "https://koreadata-api.pages.dev";
const n = Object.keys((await (await fetch(origin + "/openapi.json")).json()).paths).length;
const env = { ...process.env }; delete env.X402_PRIVATE_KEY;
const p = spawn("node", [new URL("../index.js", import.meta.url).pathname], { env, stdio: ["pipe", "pipe", "inherit"] });
let buf = ""; const waits = {};
p.stdout.on("data", d => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waits[m.id]?.(m); } });
let id = 0; const rpc = (method, params) => new Promise(r => { waits[++id] = r; p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } });
p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
const tools = (await rpc("tools/list", {})).result.tools;
console.log("openapi paths:", n, "tools:", tools.length, tools.length === n ? "OK" : "FAIL");
const t = tools.find(t => t.name === "weather_forecast") || tools[0];
const args = Object.fromEntries((t.inputSchema.required || []).map(k => [k, k === "city" ? "seoul" : "1"]));
const out = JSON.parse((await rpc("tools/call", { name: t.name, arguments: args })).result.content[0].text);
console.log("call", t.name, "->", out.payment_required ? "402 notice OK" : "FAIL", "price_usdc=", out.price_usdc, "network=", out.network);
p.kill(); process.exit(tools.length === n && out.payment_required ? 0 : 1);
