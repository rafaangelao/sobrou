import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

test("sw.js: pedidos para /api/ passam direto, sem cache", () => {
  assert.match(sw, /url\.pathname\.startsWith\("\/api\/"\)\) return;/);
});
test("sw.js: todo arquivo da lista BASE existe e o banco.js está nela", () => {
  const base = [...sw.match(/const BASE = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
  assert.ok(base.includes("/js/banco.js"));
  assert.ok(base.includes("/js/cartao.js") && base.includes("/js/telas/cartao.js"));
  for (const p of base.filter(p => p !== "/")) assert.ok(existsSync(new URL(".." + p, import.meta.url)), p);
});
