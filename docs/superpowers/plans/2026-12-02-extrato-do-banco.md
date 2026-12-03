# Extrato do banco (Meu Pluggy) — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O Sobrou busca sozinho, ao abrir, o extrato da conta e as compras do cartão do Rafael pelo Meu Pluggy e mostra "N novos do banco · Conferir", que abre a conferência de sempre.

**Architecture:** Uma função do Vercel (`api/banco.js`) confere o login do Supabase, busca no Pluggy e devolve só seis campos por transação. No app, um módulo puro (`js/banco.js`) converte e filtra. O `painel.js` liga tudo ao `montarLote` e à tela de conferência que já existem. As recusas ficam em `estado.apagados["banco:<id>"]`, que já sincroniza entre aparelhos.

**Tech Stack:** HTML, CSS e JS puro (ES modules, sem build), Vercel Functions (Node, `Request`/`Response` padrão da web), Supabase Auth, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-02-extrato-do-banco-design.md`

## Global Constraints

- Nenhuma dependência nova. Node 22 ou mais novo. Testes com `node:test` e `node:assert/strict`, rodados por `npm test`.
- A lógica fica em funções puras e testáveis em `js/`. Telas são funções `dados → HTML`.
- Nenhum segredo no repo, que é público. As 4 variáveis (`PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET`, `PLUGGY_ITEM_IDS`, `SOBROU_DONO_ID`) existem só no Vercel. **O próprio Rafael cola os valores.** O agente nunca digita nem lê chave ou segredo.
- A função nunca escreve no log corpo de resposta, token ou transação. Só o código do erro.
- A resposta de `/api/banco` tem só `id, data, descricao, valor, tipo, conta` por transação, mais `avisos`.
- **Commits:** autor `rafaangelao <220088938+rafaangelao@users.noreply.github.com>` (já configurado no repo), sem `Co-Authored-By` nem assinatura de IA. **Antes de qualquer commit, mostrar repo, branch, arquivos e mensagem completa, e esperar o ok do Rafael.** Quando houver vários commits seguidos, mostrar todos de uma vez e esperar um ok só. Subagente não commita.
- Push, deploy (pré-visualização ou produção), variáveis no Vercel e qualquer escrita no Supabase: só com ok explícito do Rafael naquele momento.
- Textos de tela em português do Brasil, como no spec.
- Branch: `feat/extrato-do-banco`.

## Review Focus

1. **Só entradas chegam do banco** (por exemplo, só o salário caiu). O `montarLote` decide entrada ou gasto pelo sinal apenas quando há algum negativo no lote. Sem negativo, um "TED RECEBIDA" viraria gasto. O esperado é que linhas do banco sempre respeitem o sinal. Corrigido na Task 5, passo 5, e verificado com dado real na Task 7, passo 4 (o `montarLote` mora no `painel.js`, que não tem teste de unidade).
2. **Compra às 22h em São Paulo** chega como o dia seguinte em UTC. O esperado é que fique no dia do Brasil. Teste na Task 3.
3. **Data sem hora** (`"2026-12-01"`) não pode voltar um dia ao converter. Teste na Task 3.
4. **Pagamento da fatura dentro da conta do cartão** chega como crédito. O esperado é que não vire "entrada", porque cada compra já veio. Teste na Task 1.
5. **Recusar no celular e abrir no computador.** O esperado é que a linha recusada não volte no outro aparelho. Teste na Task 2 (a junção leva a marca `banco:`).

---

### Task 1: Módulo puro `js/banco.js`

**Files:**
- Create: `js/banco.js`
- Test: `testes/banco.test.js`

**Interfaces:**
- Consumes: `normalizar(s)` de `js/base.js`.
- Produces:
  - `paraBrutos(transacoes: {id,data,descricao,valor,tipo,conta}[]) → {data:string, descricao:string, valor:number, bancoId:string}[]`, com valor negativo para saída;
  - `soNovos(brutos, estado) → brutos[]`;
  - `deveBuscar(ultimaEm: number|null, agora: number) → boolean`;
  - `INTERVALO_BUSCA = 21600000`.

- [ ] **Step 1: Escrever o teste que falha**

```js
// testes/banco.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { paraBrutos, soNovos, deveBuscar, INTERVALO_BUSCA } from "../js/banco.js";
import { estadoVazio } from "../js/juntar.js";

const T = (id, tipo, conta, valor, descricao = "Loja", data = "2026-12-01") => ({ id, data, descricao, valor, tipo, conta });

test("paraBrutos: saída negativa e entrada positiva, na conta e no cartão", () => {
  const b = paraBrutos([
    T("a", "DEBIT", "BANK", 100, "Pix enviado Maria"),
    T("b", "CREDIT", "BANK", 5000, "TED recebida Empresa"),
    T("c", "DEBIT", "CREDIT", 42.9, "IFOOD"),
    T("d", "CREDIT", "CREDIT", 42.9, "Estorno IFOOD"),
  ]);
  assert.deepEqual(b.map(x => [x.bancoId, x.valor]), [["a", -100], ["b", 5000], ["c", -42.9], ["d", 42.9]]);
  assert.equal(b[0].descricao, "Pix enviado Maria");
  assert.equal(b[0].data, "2026-12-01");
});
test("paraBrutos: pagamento da fatura dentro do cartão não vira entrada", () => {
  const b = paraBrutos([T("p", "CREDIT", "CREDIT", 1500, "Pagamento recebido"), T("q", "CREDIT", "CREDIT", 900, "PAGAMENTO DE FATURA")]);
  assert.deepEqual(b, []);
});
test("paraBrutos: descarta linha sem id, sem data ou com valor zero; descrição vazia ganha rótulo", () => {
  const b = paraBrutos([T("", "DEBIT", "BANK", 10), { ...T("x", "DEBIT", "BANK", 10), data: "" }, T("z", "DEBIT", "BANK", 0), T("v", "DEBIT", "BANK", 5, "  ")]);
  assert.deepEqual(b, [{ data: "2026-12-01", descricao: "Sem descrição", valor: -5, bancoId: "v" }]);
});
test("paraBrutos: aceita lista vazia ou ausente", () => {
  assert.deepEqual(paraBrutos([]), []);
  assert.deepEqual(paraBrutos(undefined), []);
});
test("soNovos: tira o que já virou lançamento e o que foi recusado", () => {
  const e = estadoVazio(1);
  e.lancamentos.push({ id: "l1", bancoId: "a", tipo: "gasto", data: "2026-12-01", valor: 1, descricao: "x", categoria: "Outros", editadoEm: 1 });
  e.apagados["banco:b"] = 5;
  const brutos = ["a", "b", "c"].map(id => ({ data: "2026-12-01", descricao: "x", valor: -1, bancoId: id }));
  assert.deepEqual(soNovos(brutos, e).map(x => x.bancoId), ["c"]);
});
test("deveBuscar: nunca buscou, antes e depois de 6 horas", () => {
  assert.equal(deveBuscar(null, 1000), true);
  assert.equal(deveBuscar(1000, 1000 + INTERVALO_BUSCA - 1), false);
  assert.equal(deveBuscar(1000, 1000 + INTERVALO_BUSCA), true);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `node --test testes/banco.test.js`
Expected: FAIL com `Cannot find module` para `js/banco.js`.

- [ ] **Step 3: Implementar o mínimo**

```js
// js/banco.js
/* Extrato do banco (Meu Pluggy): converte, filtra o que é novo e decide quando buscar. Funções puras. */
import { normalizar } from "./base.js";

export const INTERVALO_BUSCA = 6 * 60 * 60 * 1000;   /* o Meu Pluggy só atualiza uma vez por dia */

/* saída negativa, entrada positiva.
   shortcut: a regra usa só o campo `tipo` (DEBIT/CREDIT); confirmar na sondagem (Task 6) e ajustar aqui se o Pluggy fugir disso */
export function paraBrutos(transacoes){
  const out = [];
  for (const t of transacoes || []){
    const valor = Math.abs(Number(t.valor));
    if (!t.id || !t.data || !Number.isFinite(valor) || valor === 0) continue;
    const descricao = String(t.descricao || "").trim() || "Sem descrição";
    /* no cartão, a fatura paga entra como crédito: o gasto já veio compra por compra */
    if (t.conta === "CREDIT" && t.tipo === "CREDIT" && normalizar(descricao).includes("pagamento")) continue;
    out.push({ data: t.data, descricao, valor: t.tipo === "CREDIT" ? valor : -valor, bancoId: String(t.id) });
  }
  return out;
}

export function soNovos(brutos, estado){
  const usados = new Set(estado.lancamentos.map(l => l.bancoId).filter(Boolean));
  return brutos.filter(b => !usados.has(b.bancoId) && !estado.apagados["banco:" + b.bancoId]);
}

export const deveBuscar = (ultimaEm, agora) => !ultimaEm || agora - ultimaEm >= INTERVALO_BUSCA;
```

- [ ] **Step 4: Rodar e ver passar**

Run: `node --test testes/banco.test.js`
Expected: PASS (6 testes)

- [ ] **Step 5: Commit** (mostrar a mensagem e esperar o ok)

```bash
git add js/banco.js testes/banco.test.js
git commit -m "feat: módulo do extrato do banco (converter, filtrar novos, intervalo)"
```

---

### Task 2: Apagar lançamento do banco marca a recusa

**Files:**
- Modify: `js/juntar.js:58-64` (`apagarLancamento`)
- Test: `testes/juntar.test.js` (acrescentar no fim)

**Interfaces:**
- Consumes: nada novo.
- Produces: `apagarLancamento(estado, id, agora) → boolean`, com a mesma assinatura. Quando o lançamento tem `bancoId`, também grava `estado.apagados["banco:" + bancoId] = agora`.

- [ ] **Step 1: Escrever os testes que falham**

```js
// acrescentar em testes/juntar.test.js
test("apagar lançamento que veio do banco marca o código do banco", () => {
  const e = estadoVazio(1);
  e.lancamentos.push({ id:"x", bancoId:"pl-9", tipo:"gasto", data:"2026-12-01", valor:35, descricao:"ifood", categoria:"Outros", editadoEm:1 });
  assert.equal(apagarLancamento(e, "x", 50), true);
  assert.equal(e.apagados.x, 50);
  assert.equal(e.apagados["banco:pl-9"], 50);
});
test("a recusa do banco feita num aparelho chega no outro pela junção", () => {
  const celular = base({ apagados: { "banco:pl-7": 70 } });
  const pc = base();
  assert.equal(juntar(pc, celular).apagados["banco:pl-7"], 70);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `node --test testes/juntar.test.js`
Expected: FAIL no primeiro teste novo (`e.apagados["banco:pl-9"]` é `undefined`). O segundo já passa, porque a junção é genérica. Ele fica como trava.

- [ ] **Step 3: Implementar**

Trocar o corpo de `apagarLancamento` em `js/juntar.js` por:

```js
export function apagarLancamento(estado, id, agora){
  const l = estado.lancamentos.find(x => x.id === id);
  if (!l) return false;
  estado.lancamentos = estado.lancamentos.filter(x => x.id !== id);
  estado.apagados[id] = agora;
  if (l.bancoId) estado.apagados["banco:" + l.bancoId] = agora;   /* não volta na próxima busca do banco */
  return true;
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npm test`
Expected: PASS em todos (109 antigos + os 6 da Task 1 + 2 novos).

- [ ] **Step 5: Commit** (mostrar a mensagem e esperar o ok)

```bash
git add js/juntar.js testes/juntar.test.js
git commit -m "feat: apagar lançamento do banco impede que ele volte"
```

---

### Task 3: Função `api/banco.js`

**Files:**
- Create: `api/banco.js`
- Test: `testes/api-banco.test.js`

**Interfaces:**
- Consumes: `SUPABASE_URL` e `SUPABASE_CHAVE` de `js/config.js`.
- Produces:
  - `POST /api/banco` (cabeçalho `Authorization: Bearer <token>`, corpo opcional `{desde}`) responde `200 {transacoes:[{id,data,descricao,valor,tipo,conta}], avisos:[{banco,problema}]}`, ou `401 {erro:"nao-autorizado"}`, ou `502 {erro:"pluggy", mensagem}`, ou `503 {erro:"nao-configurado"}`;
  - `responder(request, env, f = fetch, agora = Date.now()) → Promise<Response>`, exportado para teste;
  - `dataBR(iso) → "AAAA-MM-DD"`.
- Nota: com `export const POST`, o próprio Vercel responde 405 para os outros métodos. Por isso não há teste de 405.

- [ ] **Step 1: Escrever os testes que falham**

```js
// testes/api-banco.test.js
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
  "https://api.pluggy.ai/transactions?accountId=c1": url => resp(url.includes("page=1")
    ? { totalPages: 2, results: [tx("t1")] } : { totalPages: 2, results: [tx("t2", { type: "CREDIT", amount: 50 })] }),
  "https://api.pluggy.ai/transactions?accountId=c2": resp({ totalPages: 1, results: [tx("t3", { amount: 42.9 })] }),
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
  assert.ok(chamadas.some(u => u.includes("from=2026-10-23") && u.includes("to=2026-12-02")));
});
test("desde: respeita o pedido e nunca passa de 90 dias", async () => {
  const a = feliz();
  await responder(pedido("Bearer tok", { desde: "2026-11-20" }), ENV, a.f, AGORA);
  assert.ok(a.chamadas.some(u => u.includes("from=2026-11-20")));
  const b = feliz();
  await responder(pedido("Bearer tok", { desde: "2020-01-01" }), ENV, b.f, AGORA);
  assert.ok(b.chamadas.some(u => u.includes("from=2026-09-03")));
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
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `node --test testes/api-banco.test.js`
Expected: FAIL com `Cannot find module` para `api/banco.js`.

- [ ] **Step 3: Implementar**

```js
// api/banco.js
/* Busca o extrato no Meu Pluggy só para o dono do Sobrou. As chaves ficam nas variáveis do Vercel, nunca no repo. */
import { SUPABASE_URL, SUPABASE_CHAVE } from "../js/config.js";

const PLUGGY = "https://api.pluggy.ai";
const DIA = 864e5, PADRAO_DIAS = 40, MAX_DIAS = 90;
const VENCIDO = ["LOGIN_ERROR", "OUTDATED", "WAITING_USER_INPUT"];

const json = (status, corpo) => new Response(JSON.stringify(corpo), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

/* dia do Brasil: 22h em São Paulo já é o dia seguinte em UTC */
export const dataBR = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso
  : new Date(iso).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

function janela(desde, agora){
  const dia = n => dataBR(new Date(agora - n * DIA).toISOString());
  const pedido = /^\d{4}-\d{2}-\d{2}$/.test(desde || "") ? desde : dia(PADRAO_DIAS);
  return { from: pedido < dia(MAX_DIAS) ? dia(MAX_DIAS) : pedido, to: dia(0) };
}

export async function responder(request, env, f = fetch, agora = Date.now()){
  const { PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET, PLUGGY_ITEM_IDS, SOBROU_DONO_ID } = env;
  if (!PLUGGY_CLIENT_ID || !PLUGGY_CLIENT_SECRET || !PLUGGY_ITEM_IDS || !SOBROU_DONO_ID)
    return json(503, { erro: "nao-configurado" });
  const auth = request.headers.get("authorization") || "";
  if (!/^Bearer \S+$/.test(auth)) return json(401, { erro: "nao-autorizado" });

  try {
    const quem = await f(SUPABASE_URL + "/auth/v1/user", { headers: { apikey: SUPABASE_CHAVE, Authorization: auth } });
    const user = quem.ok ? await quem.json() : null;
    if (!user || user.id !== SOBROU_DONO_ID) return json(401, { erro: "nao-autorizado" });

    const corpo = await request.json().catch(() => ({}));
    const { from, to } = janela(corpo?.desde, agora);

    const ra = await f(PLUGGY + "/auth", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId: PLUGGY_CLIENT_ID, clientSecret: PLUGGY_CLIENT_SECRET }) });
    if (!ra.ok) throw new Error("auth " + ra.status);
    const { apiKey } = await ra.json();
    const pegar = async caminho => {
      const r = await f(PLUGGY + caminho, { headers: { "X-API-KEY": apiKey } });
      if (!r.ok) throw new Error(caminho.split(/[/?]/)[1] + " " + r.status);   /* só o recurso e o status: sem ids no log */
      return r.json();
    };

    const transacoes = [], avisos = [];
    for (const itemId of PLUGGY_ITEM_IDS.split(",").map(s => s.trim()).filter(Boolean)){
      const item = await pegar("/items/" + encodeURIComponent(itemId));
      if (VENCIDO.includes(item.status)){
        avisos.push({ banco: item.connector?.name || "banco", problema: "autorizacao-vencida" });
        continue;
      }
      const contas = (await pegar("/accounts?itemId=" + encodeURIComponent(itemId))).results || [];
      for (const c of contas.filter(c => c.type === "BANK" || c.type === "CREDIT")){
        for (let page = 1, total = 1; page <= total; page++){
          const p = await pegar(`/transactions?accountId=${encodeURIComponent(c.id)}&from=${from}&to=${to}&pageSize=500&page=${page}`);
          total = p.totalPages || 1;
          for (const t of p.results || []) transacoes.push({
            id: t.id, data: dataBR(t.date), descricao: t.description || t.descriptionRaw || "",
            valor: Math.abs(Number(t.amount) || 0), tipo: t.type, conta: c.type });
        }
      }
    }
    return json(200, { transacoes, avisos });
  } catch (e){
    console.error("banco: falhou", e.message);
    return json(502, { erro: "pluggy", mensagem: "Não consegui falar com o banco agora." });
  }
}

export const POST = request => responder(request, process.env);
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npm test`
Expected: PASS em todos (os 7 novos de `api-banco.test.js` incluídos).

- [ ] **Step 5: Commit** (mostrar a mensagem e esperar o ok)

```bash
git add api/banco.js testes/api-banco.test.js
git commit -m "feat: função /api/banco que busca o extrato no Meu Pluggy só para o dono"
```

---

### Task 4: Modo offline nunca guarda `/api/`

**Files:**
- Modify: `sw.js` (constante `CACHE`, lista `BASE`, comentário do topo, evento `fetch`)
- Test: `testes/sw.test.js`

**Interfaces:**
- Consumes: `js/banco.js` (Task 1) entra na lista do cache.
- Produces: o `sw.js` não intercepta `/api/*`.

- [ ] **Step 1: Escrever o teste que falha**

```js
// testes/sw.test.js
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
  for (const p of base.filter(p => p !== "/")) assert.ok(existsSync(new URL(".." + p, import.meta.url)), p);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `node --test testes/sw.test.js`
Expected: FAIL nos dois testes.

- [ ] **Step 3: Implementar**

Em `sw.js`:
- trocar `const CACHE = "painel-v4";` por `const CACHE = "painel-v5";`;
- na lista `BASE`, trocar `"/js/painel.js", "/js/base.js",` por `"/js/painel.js", "/js/base.js", "/js/banco.js",`;
- no comentário do topo, trocar `O que vai para o Supabase (dados e login) nunca passa por aqui.` por `O que vai para o Supabase (dados e login) e para /api/ (extrato do banco) nunca passa por aqui.`;
- no evento `fetch`, logo depois de `const url = new URL(req.url);`, acrescentar:

```js
  if (url.pathname.startsWith("/api/")) return;   /* extrato do banco nunca vai para o cache */
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npm test`
Expected: PASS em todos.

- [ ] **Step 5: Commit** (mostrar a mensagem e esperar o ok)

```bash
git add sw.js testes/sw.test.js
git commit -m "fix: modo offline não guarda nada de /api/"
```

---

### Task 5: Ligar no app (aviso no Início, botão, busca automática, importar)

**Files:**
- Modify: `js/telas/inicio.js:49` (`telaInicio`)
- Modify: `js/nuvem.js` (nova `buscarBanco`, no fim)
- Modify: `js/painel.js`: imports (linhas 1–16), `ui` (linha 41), `montarLote` (linhas 288–323), `abaImportar` (linha 718), `inicio:` no mapa de telas (linha 881), a ação `case "importar"` (linha 1409) e as novas `case "conferir-banco"` e `case "buscar-banco"`, `entrou` (linha 1645) e o `visibilitychange` (linha 1741)
- Test: `testes/inicio.test.js` (acrescentar no fim)

**Interfaces:**
- Consumes: `paraBrutos`, `soNovos`, `deveBuscar` (Task 1); `POST /api/banco` (Task 3).
- Produces:
  - `telaInicio({ lancamentos, periodo, hoje, fixas = null, banco = 0 })`;
  - `nuvem.buscarBanco(desde?) → Promise<{transacoes, avisos} | {erro, mensagem?}>`;
  - lançamentos importados do banco levam `bancoId`.

- [ ] **Step 1: Escrever os testes da pílula (falham)**

```js
// acrescentar em testes/inicio.test.js
test("pílula do banco: aparece com N novos e abre a conferência", () => {
  const h = tela({ banco: 3 });
  assert.match(h, /3 novos do banco · Conferir/);
  assert.match(h, /data-acao="conferir-banco"/);
  assert.match(tela({ banco: 1 }), /1 novo do banco · Conferir/);
});
test("pílula do banco: some com zero e aparece até em mês vazio", () => {
  assert.doesNotMatch(tela(), /conferir-banco/);
  assert.match(telaInicio({ lancamentos: [], periodo: "2026-11", hoje: HOJE, banco: 2 }), /2 novos do banco/);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `node --test testes/inicio.test.js`
Expected: FAIL nos 2 testes novos.

- [ ] **Step 3: Implementar a pílula em `js/telas/inicio.js`**

Renomear a função atual `export function telaInicio({ lancamentos, periodo, hoje, fixas = null }){` para `function raioX({ lancamentos, periodo, hoje, fixas = null }){`, sem mudar o corpo. Acrescentar logo acima dela:

```js
/* extrato novo do banco esperando conferência; reaproveita o estilo do aviso de fixas */
function avisoBanco(n){
  if (!n) return "";
  return `<button type="button" class="aviso-fixas" data-acao="conferir-banco">
    ${iconeUI("importar", 18)}<span>${n} novo${n === 1 ? "" : "s"} do banco · Conferir</span>${iconeUI("seta", 16)}</button>`;
}

export function telaInicio({ banco = 0, ...resto }){
  return avisoBanco(banco) + raioX(resto);
}
```

Run: `node --test testes/inicio.test.js`
Expected: PASS.

- [ ] **Step 4: `buscarBanco` em `js/nuvem.js`** (no fim do arquivo)

```js
/* pede o extrato do banco à função do Vercel, com o crachá da sessão; nunca lança erro */
export async function buscarBanco(desde){
  try {
    const { data } = await (await obter()).auth.getSession();
    const token = data.session?.access_token;
    if (!token) return { erro: "nao-autorizado" };
    const r = await fetch("/api/banco", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(desde ? { desde } : {}),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    /* 404 = rodando sem a função (servidor local): trata como não configurado */
    return { erro: j.erro || (r.status === 404 ? "nao-configurado" : "rede"), mensagem: j.mensagem };
  } catch { return { erro: "rede" }; }
}
```

- [ ] **Step 5: `montarLote` leva o `bancoId` e respeita o sinal do banco** (`js/painel.js`)

Trocar:
```js
  const temNegativo = brutos.some(b => b.valor < 0);
```
por:
```js
  /* linha do banco sempre vem com sinal: positivo é entrada mesmo sem nenhum negativo no lote */
  const temNegativo = brutos.some(b => b.valor < 0 || b.bancoId);
```
E trocar:
```js
    lote.push({ data: b.data, descricao: b.descricao, valor, tipo, categoria, origem, repetido, incluir: !repetido, fixa });
```
por:
```js
    lote.push({ data: b.data, descricao: b.descricao, valor, tipo, categoria, origem, repetido, incluir: !repetido, fixa,
                ...(b.bancoId ? { bancoId: b.bancoId } : {}) });
```

- [ ] **Step 6: Estado e busca automática** (`js/painel.js`)

Import, junto dos outros:
```js
import { paraBrutos, soNovos, deveBuscar } from "./banco.js";
```
Trocar a linha do `ui`:
```js
let ui = { aba:"inicio", periodo:null, tipoForm:"gasto", cortes:{}, lote:null, busca:"", filtro:"tudo", bancoLote:null, bancoMsg:"" };
```
Logo abaixo de `let ultimoToqueFixa = 0; …`:
```js
const CHAVE_BANCO = "sobrou:bancoEm";
let bancoDesligado = false, buscandoBanco = false;
```
Acrescentar a função, logo antes de `/* ============================ ABA: IMPORTAR`:
```js
/* busca o extrato no banco; automática respeita 6h por aparelho, manual (botão) não */
async function buscarDoBanco(manual = false){
  if (bancoDesligado || buscandoBanco || !usuario || !navigator.onLine) return;
  const agora = Date.now();
  if (!manual && !deveBuscar(lerLocal(CHAVE_BANCO), agora)) return;
  buscandoBanco = true;
  gravarLocal(CHAVE_BANCO, agora);   /* grava mesmo se falhar: não repete a cada abertura */
  try {
    const r = await nuvem.buscarBanco();
    if (r.erro === "nao-configurado"){ bancoDesligado = true; ui.bancoLote = null; ui.bancoMsg = ""; render(); return; }
    if (r.erro === "nao-autorizado") return;
    if (r.erro){
      ui.bancoMsg = r.mensagem || "Não consegui falar com o banco agora.";
      if (manual) torrada(ui.bancoMsg);
      if (manual || ui.aba === "importar") render();
      return;
    }
    ui.bancoMsg = (r.avisos || []).map(a => `A autorização do ${a.banco} venceu. Renove no Meu Pluggy.`).join(" ");
    const novos = soNovos(paraBrutos(r.transacoes), estado);
    const lote = novos.length ? montarLote(novos) : [];
    const n = lote.filter(x => x.incluir).length;
    ui.bancoLote = n ? lote : null;
    if (manual){
      if (n){ ui.lote = lote; window.scrollTo({ top: 0, behavior: "smooth" }); }
      else torrada("Nada novo no banco.");
    }
    if (manual || ui.aba === "inicio") render();   /* não redesenha a Importar no meio de um texto colado */
  } finally { buscandoBanco = false; }
}
```
No mapa de telas, trocar a linha `inicio:`:
```js
  inicio:     () => telaInicio({ lancamentos: estado.lancamentos, periodo: ui.periodo, hoje: hoje(), fixas: fixasAPagar(),
                                 banco: ui.bancoLote?.filter(r => r.incluir).length || 0 }),
```
Em `entrou(u)`, depois de `await sincronizar();`:
```js
  buscarDoBanco();   /* depois de juntar com a nuvem, para saber o que o outro aparelho já importou */
```
No `visibilitychange`, trocar `if (usuario) sincronizar(); else esperarSafari();` por:
```js
    if (usuario){ sincronizar(); buscarDoBanco(); } else esperarSafari();
```

- [ ] **Step 7: Botão e mensagem na Importar** (`abaImportar`)

Na versão sem lote, logo antes de `${blocoAprendido()}`, acrescentar:
```js
      ${usuario && !bancoDesligado ? `
      <div class="brisa"><button class="btn" type="button" data-acao="buscar-banco">Buscar do banco agora</button></div>` : ""}
      ${ui.bancoMsg ? `<p class="sub">${esc(ui.bancoMsg)}</p>` : ""}
```

- [ ] **Step 8: Ações** (no `switch` das ações, junto de `case "cancelar-lote"`)

```js
    case "buscar-banco": buscarDoBanco(true); break;
    case "conferir-banco":
      if (!ui.bancoLote) break;
      ui.lote = ui.bancoLote; ui.aba = abaValida("importar"); fecharModal(); render();
      window.scrollTo({ top: 0, behavior: "smooth" });
      break;
```
No `case "importar"`, dentro do `estado.lancamentos.push({ … })`, depois de `valor: r.valor, editadoEm: Date.now(),`, acrescentar:
```js
          ...(r.bancoId ? { bancoId: r.bancoId } : {}),
```
E logo antes de `ui.lote = null;` (depois de `ui.periodo = …`):
```js
      /* linha do banco desmarcada (inclusive as repetidas) não volta na próxima busca */
      for (const r of ui.lote) if (r.bancoId && !r.incluir) estado.apagados["banco:" + r.bancoId] = Date.now();
      if (ui.lote === ui.bancoLote) ui.bancoLote = null;
```

- [ ] **Step 9: Rodar tudo e conferir à mão**

Run: `npm test`
Expected: PASS em todos.

Run: `node ferramentas/servir.mjs` e abrir `http://localhost:4173` no navegador do app.
Expected:
- o app abre sem erro no console;
- Início, Extrato, Fixas e Importar funcionam como antes;
- logado, a Importar não mostra "Buscar do banco agora", porque localmente `/api/banco` dá 404, que vira `nao-configurado`.

O comportamento com dado real (Review Focus 1, por exemplo) é verificado na Task 7.

- [ ] **Step 10: Commit** (mostrar a mensagem e esperar o ok)

```bash
git add js/telas/inicio.js js/nuvem.js js/painel.js testes/inicio.test.js
git commit -m "feat: Sobrou busca o extrato do banco sozinho e pede conferência"
```

---

### Task 6: Sondagem com a conta real (junto com o Rafael)

**Files:**
- Create: `ferramentas/sondar-pluggy.mjs`
- Modify (se a sondagem mostrar diferença): `js/banco.js`, `testes/banco.test.js`, `api/banco.js`, `testes/api-banco.test.js`

**Interfaces:**
- Consumes: variáveis `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET`, `PLUGGY_ITEM_IDS` no terminal do Rafael.
- Produces: o formato real, anotado no PR, e os casos reais nos testes.

- [ ] **Step 1: Rafael cria as contas (guiar passo a passo, sem digitar nada por ele)**
  1. meu.pluggy.ai: criar conta e conectar os bancos e cartões.
  2. dashboard.pluggy.ai, com a mesma conta: adicionar o conector **MeuPluggy**, criar uma aplicação e copiar Client ID e Client Secret para um lugar seguro dele.
  3. Aplicações → a aplicação → Demo → Conectar conta → escolher **MeuPluggy**, entrar e anotar o código do item.

- [ ] **Step 2: Criar o script de sondagem**

```js
// ferramentas/sondar-pluggy.mjs
/* Mostra o FORMATO dos dados do Meu Pluggy (tipos, sinais, parcelas, status), não os valores.
   Uso no PowerShell, com as chaves só no terminal:
     $env:PLUGGY_CLIENT_ID="..."; $env:PLUGGY_CLIENT_SECRET="..."; $env:PLUGGY_ITEM_IDS="..."
     node ferramentas/sondar-pluggy.mjs */
const P = "https://api.pluggy.ai";
const { PLUGGY_CLIENT_ID: clientId, PLUGGY_CLIENT_SECRET: clientSecret, PLUGGY_ITEM_IDS = "" } = process.env;
if (!clientId || !clientSecret || !PLUGGY_ITEM_IDS){
  console.error("Faltam PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET e PLUGGY_ITEM_IDS no terminal.");
  process.exit(1);
}
const ra = await fetch(P + "/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId, clientSecret }) });
if (!ra.ok){ console.error("Pluggy recusou as chaves:", ra.status); process.exit(1); }
const { apiKey } = await ra.json();
const pegar = async c => { const r = await fetch(P + c, { headers: { "X-API-KEY": apiKey } }); if (!r.ok) throw new Error(c.split("?")[0] + " " + r.status); return r.json(); };
const desde = new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10);

for (const id of PLUGGY_ITEM_IDS.split(",").map(s => s.trim()).filter(Boolean)){
  const item = await pegar("/items/" + id);
  console.log(`\nItem: conector=${item.connector?.name} status=${item.status} execucao=${item.executionStatus}`);
  for (const c of (await pegar("/accounts?itemId=" + id)).results || []){
    const { results = [], totalPages } = await pegar(`/transactions?accountId=${c.id}&from=${desde}&pageSize=500`);
    console.log(`  Conta tipo=${c.type} subtipo=${c.subtype} transações=${results.length} páginas=${totalPages}`);
    const grupos = {};
    for (const t of results) (grupos[`${t.type} sinal=${Math.sign(t.amount)}`] ||= []).push(t);
    for (const [k, ts] of Object.entries(grupos))
      console.log(`    ${k}: ${ts.length} · ex.: ${ts.slice(0, 3).map(t => JSON.stringify((t.description || "").slice(0, 30))).join(", ")} · data ex.: ${ts[0].date}`);
    const parc = results.find(t => t.creditCardMetadata?.totalInstallments > 1);
    if (parc) console.log(`    Parcela: ${JSON.stringify({ n: parc.creditCardMetadata.installmentNumber, de: parc.creditCardMetadata.totalInstallments, data: parc.date, descr: parc.description })}`);
  }
}
```

- [ ] **Step 3: Rafael roda e cola a saída**

Rafael roda, no terminal dele (as chaves não passam pelo chat):
```powershell
node ferramentas/sondar-pluggy.mjs
```
Anotar:
- (a) compra no cartão e Pix de saída vêm como `DEBIT`? Entrada e estorno vêm como `CREDIT`?
- (b) como aparece o pagamento da fatura dentro da conta do cartão (descrição);
- (c) como vem uma parcela (data de cada parcela ou só a da compra);
- (d) `status` do item.

- [ ] **Step 4: Ajustar, se precisar**

Se (a) ou (b) fugirem da regra da Task 1, primeiro escrever o caso real como teste novo em `testes/banco.test.js` e ver falhar. Depois ajustar `paraBrutos` e ver passar (`npm test`). Se (d) mostrar outro valor para "autorização vencida", acrescentar esse valor em `VENCIDO` (`api/banco.js`), com um caso no teste "autorização vencida" de `testes/api-banco.test.js`. Se nada fugir, tirar o `shortcut:` do comentário em `paraBrutos` e escrever ali a regra confirmada.

- [ ] **Step 5: Commit** (mostrar a mensagem e esperar o ok)

```bash
git add ferramentas/sondar-pluggy.mjs js/banco.js testes/banco.test.js api/banco.js testes/api-banco.test.js
git commit -m "chore: sondagem do Meu Pluggy e regra de sinal confirmada com dado real"
```

---

### Task 7: Pré-visualização, teste de ponta a ponta e PR

**Files:** nenhum arquivo novo.

- [ ] **Step 1: Id do usuário no Supabase (só leitura)**

Ler com uma consulta de leitura (`select id from auth.users where email = '<e-mail que o Rafael informar>'`) e mostrar ao Rafael. Nada é escrito no Supabase.

- [ ] **Step 2: Rafael cola as 4 variáveis no Vercel**

Vercel → projeto `painel-do-meu-dinheiro` → Settings → Environment Variables. Cadastrar `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET`, `PLUGGY_ITEM_IDS` e `SOBROU_DONO_ID`, marcando **Preview** e **Production**.

- [ ] **Step 3: Push do branch (com ok)**

Mostrar o que vai subir e esperar o ok. Depois:
```bash
git push -u origin feat/extrato-do-banco
```
Se o projeto do Vercel estiver ligado ao GitHub, o push gera a pré-visualização. Se não estiver, pedir ok para um deploy de pré-visualização (nunca produção) pelo Vercel.

- [ ] **Step 4: Teste de ponta a ponta na pré-visualização** (Rafael entra com o login dele)
  - Abrir logado: em poucos segundos aparece "N novos do banco · Conferir". Se tudo já foi importado, nada aparece.
  - Conferir: compras do cartão como gasto, Pix recebido ou salário como **entrada** (inclusive num lote que só tenha entradas), nenhum "pagamento recebido" do cartão, datas no dia certo.
  - Desmarcar uma linha, importar, depois "Buscar do banco agora": a linha desmarcada não volta, e aparece "Nada novo no banco." se for o caso.
  - Apagar um lançamento importado do banco, depois "Buscar do banco agora": ele não volta.
  - Numa aba anônima, sem login, fazer `POST /api/banco`: a resposta é `401`.
  - DevTools → Application → Cache Storage → `painel-v5`: nenhuma entrada `/api/banco`.

- [ ] **Step 5: Abrir o PR (com ok)**

Mostrar título e corpo e esperar o ok. Sem assinatura de IA e sem link de sessão.
```bash
gh pr create --base main --head feat/extrato-do-banco --title "Extrato do banco direto no Sobrou (Meu Pluggy)" --body-file <arquivo com o corpo aprovado>
```

- [ ] **Step 6: Produção só com ok**

O merge na `main`, que publica em produção, acontece só quando o Rafael disser naquele momento.
