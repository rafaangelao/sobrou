import { test } from "node:test";
import assert from "node:assert/strict";
import { responder, dataBR } from "../api/banco.js";
import { SUPABASE_URL } from "../js/config.js";

const ENV = { PLUGGY_CLIENT_ID: "cid", PLUGGY_CLIENT_SECRET: "sec", PLUGGY_ITEM_IDS: "item1", SOBROU_DONO_ID: "dono" };
const AGORA = Date.parse("2026-12-02T15:00:00Z");
const pedido = (auth = "Bearer tok", corpo = {}) =>
  new Request("https://sobrou.test/api/banco", { method: "POST", headers: auth ? { authorization: auth } : {}, body: JSON.stringify(corpo) });
const resp = (corpo, status = 200) => new Response(JSON.stringify(corpo), { status });

/* fetch falso: responde por prefixo de URL e anota o que foi chamado */
function falso(rotas){
  const chamadas = [];
  const f = async (url, opts = {}) => {
    chamadas.push(url);
    for (const [prefixo, r] of Object.entries(rotas)) if (url.startsWith(prefixo)) return typeof r === "function" ? r(url, opts) : r.clone();
    throw new Error("rota não esperada: " + url);
  };
  return { f, chamadas };
}
const tx = (id, extra = {}) => ({ id, date: "2026-12-01T15:00:00.000Z", description: "Loja " + id, amount: -10, type: "DEBIT",
  balance: 999, accountNumber: "123", category: "Shopping", ...extra });
const feliz = (extra = {}) => falso({
  [SUPABASE_URL + "/auth/v1/user"]: resp({ id: "dono", email: "x@y" }),
  "https://api.pluggy.ai/auth": resp({ apiKey: "k" }),
  "https://api.pluggy.ai/items/item1": resp({ id: "item1", status: "UPDATED", connector: { name: "MeuPluggy" } }),
  "https://api.pluggy.ai/accounts": resp({ results: [{ id: "c1", type: "BANK" }, { id: "c2", type: "CREDIT" }] }),
  /* o /transactions antigo responde 410 para aplicação nova; o v2 pagina por cursor e manda o próximo em `next` */
  "https://api.pluggy.ai/v2/transactions?accountId=c1": url => resp(!url.includes("after=")
    ? { next: "?accountId=c1&after=cur%3D%3D", results: [tx("t1")] } : { next: null, results: [tx("t2", { type: "CREDIT", amount: 50 })] }),
  "https://api.pluggy.ai/v2/transactions?accountId=c2": resp({ next: null, results: [tx("t3", { amount: 42.9 })] }),
  ...extra,
});

test("sem variáveis: 503 nao-configurado", async () => {
  const r = await responder(pedido(), { ...ENV, PLUGGY_CLIENT_SECRET: "" }, feliz().f, AGORA);
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { erro: "nao-configurado" });
});
test("sem crachá, crachá inválido ou outro usuário: 401 e o Pluggy nem é chamado", async () => {
  for (const [auth, user] of [["", null], ["Bearer tok", resp({}, 401)], ["Bearer tok", resp({ id: "outra-pessoa" })]]){
    const { f, chamadas } = feliz(user ? { [SUPABASE_URL + "/auth/v1/user"]: user } : {});
    const r = await responder(pedido(auth), ENV, f, AGORA);
    assert.equal(r.status, 401);
    assert.deepEqual(await r.json(), { erro: "nao-autorizado" });
    assert.ok(!chamadas.some(u => u.startsWith("https://api.pluggy.ai")));
  }
});
test("caso feliz: conta e cartão, segue as páginas, só seis campos e sem cache", async () => {
  const { f, chamadas } = feliz();
  const r = await responder(pedido(), ENV, f, AGORA);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const j = await r.json();
  assert.deepEqual(j.avisos, []);
  assert.deepEqual(j.transacoes.map(t => [t.id, t.tipo, t.conta, t.valor]),
    [["t1", "DEBIT", "BANK", 10], ["t2", "CREDIT", "BANK", 50], ["t3", "DEBIT", "CREDIT", 42.9]]);
  for (const t of j.transacoes) assert.deepEqual(Object.keys(t).sort(), ["conta", "data", "descricao", "id", "tipo", "valor"]);
  assert.ok(chamadas.some(u => u.includes("dateFrom=2026-10-23") && u.includes("dateTo=2026-12-02")));
  assert.ok(chamadas.includes("https://api.pluggy.ai/v2/transactions?accountId=c1&after=cur%3D%3D"), "segue o cursor do jeito que veio");
  assert.ok(!chamadas.some(u => /\/transactions\?/.test(u) && !u.includes("/v2/")), "nunca chama o /transactions antigo");
});
test("cursor que não acaba: para no limite de páginas em vez de girar para sempre", async () => {
  const { f, chamadas } = feliz({ "https://api.pluggy.ai/v2/transactions?accountId=c1": resp({ next: "?accountId=c1&after=x", results: [] }) });
  assert.equal((await responder(pedido(), ENV, f, AGORA)).status, 200);
  assert.ok(chamadas.filter(u => u.includes("accountId=c1")).length <= 50);
});
test("desde: respeita o pedido e nunca passa de 90 dias", async () => {
  const a = feliz();
  await responder(pedido("Bearer tok", { desde: "2026-11-20" }), ENV, a.f, AGORA);
  assert.ok(a.chamadas.some(u => u.includes("dateFrom=2026-11-20")));
  const b = feliz();
  await responder(pedido("Bearer tok", { desde: "2020-01-01" }), ENV, b.f, AGORA);
  assert.ok(b.chamadas.some(u => u.includes("dateFrom=2026-09-03")));
});
test("autorização vencida vira aviso e o item é pulado", async () => {
  const { f } = feliz({ "https://api.pluggy.ai/items/item1": resp({ id: "item1", status: "LOGIN_ERROR", connector: { name: "Nubank" } }) });
  const j = await (await responder(pedido(), ENV, f, AGORA)).json();
  assert.deepEqual(j, { transacoes: [], avisos: [{ banco: "Nubank", problema: "autorizacao-vencida" }] });
});
test("Pluggy fora do ar ou Supabase sem resposta: 502 com texto curto", async () => {
  const a = feliz({ "https://api.pluggy.ai/auth": resp({}, 500) });
  const r = await responder(pedido(), ENV, a.f, AGORA);
  assert.equal(r.status, 502);
  assert.deepEqual(await r.json(), { erro: "pluggy", mensagem: "Não consegui falar com o banco agora." });
  const b = feliz({ [SUPABASE_URL + "/auth/v1/user"]: () => { throw new Error("rede"); } });
  assert.equal((await responder(pedido(), ENV, b.f, AGORA)).status, 502);
});
test("dataBR: dia do Brasil, e data sem hora não volta um dia", () => {
  assert.equal(dataBR("2026-12-02T01:30:00.000Z"), "2026-12-01");   /* 22h30 em São Paulo */
  assert.equal(dataBR("2026-12-01T15:00:00.000Z"), "2026-12-01");
  assert.equal(dataBR("2026-12-01"), "2026-12-01");
  assert.equal(dataBR("2026-12-01T00:00:00.000Z"), "2026-12-01");   /* banco que só sabe o dia manda meia-noite UTC */
  assert.equal(dataBR("2026-12-01T00:00:00Z"), "2026-12-01");
});
