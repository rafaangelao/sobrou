# Aba do Cartão — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mais → Cartão mostra a próxima fatura de cada cartão com o vencimento, as faturas por mês, o limite e o que está parcelado, com os dados que o Meu Pluggy já manda.

**Architecture:** `api/banco.js` passa a devolver `cartoes` (limite, faturas fechadas de `/bills`, compras de 90 dias com mês da fatura e parcela) na mesma chamada de hoje. No app, `js/cartao.js` (puro) monta as faturas e as parcelas, `js/telas/cartao.js` (puro) desenha a tela, e `js/painel.js` guarda a resposta em `localStorage` (`sobrou:cartao`, só no aparelho) e liga a tela ao menu Mais.

**Tech Stack:** HTML, CSS e JS puro (ES modules, sem build), Vercel Functions (Node, `Request`/`Response`), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-03-aba-do-cartao-design.md`

## Global Constraints

- Nenhuma dependência nova. Testes com `node:test` e `node:assert/strict`, rodados por `npm test` (hoje: 133 passando).
- Lógica em funções puras e testáveis em `js/`. Telas são funções `dados → HTML`, com todo texto vindo do banco passando por `esc`.
- Nenhum segredo no repo, que é público. O agente nunca digita nem lê chave ou segredo do Pluggy.
- A função nunca escreve no log corpo de resposta, token ou transação. Só o recurso e o código do erro.
- A resposta de `/api/banco` passa a ser `{ transacoes, avisos, cartoes }`. `transacoes` continua com só `id, data, descricao, valor, tipo, conta`.
- A conferência (`transacoes`) continua só com a janela pedida (40 dias por padrão). Só o cartão em `cartoes` vem com 90 dias.
- Nada novo vai para o Supabase. A cópia do cartão e o dia de vencimento ficam só no aparelho: `sobrou:cartao` e `sobrou:cartaoVenc`.
- Classes CSS novas com prefixo `cc-`, porque `.cartao` já é o bloco de seção do app.
- Textos de tela em português do Brasil, como no spec.
- **Commits:** autor `rafaangelao <220088938+rafaangelao@users.noreply.github.com>` (já no `git config` local), sem `Co-Authored-By` nem assinatura de IA. **Antes de qualquer commit, mostrar repo, branch, arquivos e a mensagem completa, e esperar o ok do Rafael.** Vários commits seguidos: mostrar todos de uma vez e esperar um ok só. Subagente não commita.
- Push, deploy (pré-visualização ou produção) e qualquer escrita no Supabase: só com ok explícito do Rafael naquele momento.
- Branch: `feat/aba-do-cartao` (criado a partir de `feat/extrato-do-banco`).

## Review Focus

1. Duas compras parceladas diferentes na mesma loja e com o mesmo número de parcelas (ex.: "LOJA 1/3" de R$ 100 e "LOJA 1/3" de R$ 40): as duas projetam as parcelas futuras, nenhuma some. Teste na Task 2.
2. Cartão sem nenhuma compra no período: a fatura a pagar aparece com total 0 e a tela diz "Nada nesta fatura", sem erro. Testes nas Tasks 2 e 4.
3. Estorno maior que as compras do mês: o total fica negativo (crédito na fatura) e aparece assim, não some nem vira zero. Teste na Task 2.
4. Cópia antiga ou de formato diferente, com cartão sem `compras` ou `fechadas`: as contas não quebram. Teste na Task 2.
5. Descrição vinda do banco com HTML (`<b>`, aspas): sai escapada na tela. Teste na Task 4.

---

## Mapa de arquivos

| Arquivo | Papel |
|---|---|
| `js/cartao.js` (novo) | Regras puras do cartão: pagamento da fatura, mês, vencimento, dia, cópia, parcelas, faturas, parcelados |
| `js/banco.js` | `paraBrutos` passa a usar `ehPagamentoDaFatura` de `js/cartao.js` |
| `api/banco.js` | Cartão com 90 dias, `/bills`, resposta com `cartoes` |
| `js/telas/cartao.js` (novo) | HTML da aba (A pagar, Limite, Faturas, Parcelado, rodapé) |
| `js/navegacao.js` | `cartao` em `SUBTELAS` |
| `js/telas/mais.js` | Item "Cartão" no menu, só quando a função do banco está ligada |
| `js/icones.js` | Ícone `cartao` |
| `sw.js` | Arquivos novos no modo offline, `CACHE` `painel-v6` |
| `js/painel.js` | Guarda a cópia, busca sem conferência, dia de vencimento, título, tela |
| `index.html` | CSS `cc-` |
| `testes/cartao.test.js` (novo), `testes/tela-cartao.test.js` (novo), `testes/api-banco.test.js`, `testes/navegacao.test.js`, `testes/mais.test.js`, `testes/icones.test.js`, `testes/sw.test.js` | Testes |

---

### Task 1: Regras básicas do cartão num módulo só

**Files:**
- Create: `js/cartao.js`
- Modify: `js/banco.js:1-16` (import e a linha do pagamento no cartão)
- Test: `testes/cartao.test.js` (novo), `testes/banco.test.js` (já existe, não muda)

**Interfaces:**
- Consumes: `normalizar`, `mesDe`, `diasNoMes` de `js/base.js`.
- Produces (em `js/cartao.js`):
  - `VERSAO_COPIA = 1`
  - `ehPagamentoDaFatura(t: { tipo, descricao }) → boolean`
  - `mesDaCompra(c: { data: "aaaa-mm-dd", fatura: "aaaa-mm" | null }) → "aaaa-mm"`
  - `vencimento(mes: "aaaa-mm", dia: number | null) → "aaaa-mm-dd" | null`
  - `diaPadrao(cartao: { fechadas?: [{ vencimento }] }) → number | null`
  - `diaValido(v: any) → number | null` (inteiro de 1 a 31)
  - `lerCopia(c: any) → { versao: 1, em: number, cartoes: [] } | null`

- [ ] **Step 1: Write the failing test**

Criar `testes/cartao.test.js`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { ehPagamentoDaFatura, mesDaCompra, vencimento, diaPadrao, diaValido, lerCopia } from "../js/cartao.js";

test("ehPagamentoDaFatura: só crédito com 'pagamento' na descrição", () => {
  assert.equal(ehPagamentoDaFatura({ tipo: "CREDIT", descricao: "Pagamento recebido" }), true);
  assert.equal(ehPagamentoDaFatura({ tipo: "CREDIT", descricao: "PAGAMENTO TRANSPORTE" }), true);
  assert.equal(ehPagamentoDaFatura({ tipo: "CREDIT", descricao: "Estorno IFOOD" }), false);
  assert.equal(ehPagamentoDaFatura({ tipo: "DEBIT", descricao: "Pagamento de boleto" }), false);
  assert.equal(ehPagamentoDaFatura({ tipo: "CREDIT", descricao: "" }), false);
});
test("mesDaCompra: mês da fatura que o banco mandou; sem ele, mês da data", () => {
  assert.equal(mesDaCompra({ data: "2026-11-28", fatura: "2026-12" }), "2026-12");
  assert.equal(mesDaCompra({ data: "2026-11-28", fatura: null }), "2026-11");
});
test("vencimento: dia no mês; dia maior que o mês vira o último dia; sem dia, null", () => {
  assert.equal(vencimento("2026-12", 6), "2026-12-06");
  assert.equal(vencimento("2027-02", 31), "2027-02-28");
  assert.equal(vencimento("2028-02", 31), "2028-02-29");
  assert.equal(vencimento("2026-12", null), null);
});
test("diaPadrao: dia do vencimento da fatura fechada mais recente", () => {
  assert.equal(diaPadrao({ fechadas: [{ mes: "2026-10", vencimento: "2026-10-09" }, { mes: "2026-11", vencimento: "2026-11-10" }] }), 10);
  assert.equal(diaPadrao({ fechadas: [] }), null);
  assert.equal(diaPadrao({}), null);
});
test("diaValido: inteiro de 1 a 31; o resto é null", () => {
  assert.equal(diaValido("6"), 6);
  assert.equal(diaValido(31), 31);
  for (const v of ["", "0", "32", "6.5", "abc", null, undefined]) assert.equal(diaValido(v), null, String(v));
});
test("lerCopia: só aceita a versão atual bem formada", () => {
  const ok = { versao: 1, em: 5, cartoes: [] };
  assert.equal(lerCopia(ok), ok);
  for (const c of [null, "x", { versao: 2, em: 5, cartoes: [] }, { versao: 1, cartoes: [] }, { versao: 1, em: 5, cartoes: {} }])
    assert.equal(lerCopia(c), null, JSON.stringify(c));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test testes/cartao.test.js`
Expected: FAIL com `Cannot find module` apontando para `js/cartao.js`.

- [ ] **Step 3: Write minimal implementation**

Criar `js/cartao.js`:

```js
/* Cartão de crédito: faturas, vencimento e parcelas a partir do que o Meu Pluggy manda. Funções puras. */
import { normalizar, mesDe, diasNoMes } from "./base.js";

export const VERSAO_COPIA = 1;

/* a fatura paga entra no cartão como crédito ("Pagamento recebido", "PAGAMENTO TRANSPORTE"): não é compra nem estorno */
export const ehPagamentoDaFatura = t => t.tipo === "CREDIT" && normalizar(t.descricao).includes("pagamento");

export const mesDaCompra = c => c.fatura || mesDe(c.data);

export function vencimento(mes, dia){
  if (!dia) return null;
  const [a, m] = mes.split("-").map(Number);
  return mes + "-" + String(Math.min(dia, diasNoMes(a, m))).padStart(2, "0");
}

/* o banco não diz o vencimento da fatura aberta; a última fatura fechada diz o dia */
export function diaPadrao(cartao){
  const ultima = [...(cartao.fechadas || [])].sort((x, y) => (x.vencimento < y.vencimento ? 1 : -1))[0];
  return ultima ? Number(ultima.vencimento.slice(8)) : null;
}

export const diaValido = v => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 31 ? n : null; };

export const lerCopia = c => c && c.versao === VERSAO_COPIA && Number.isFinite(c.em) && Array.isArray(c.cartoes) ? c : null;
```

Em `js/banco.js`, trocar o import e a linha do pagamento:

```js
import { normalizar } from "./base.js";
import { ehPagamentoDaFatura } from "./cartao.js";
```

e, dentro de `paraBrutos`, substituir

```js
    /* no cartão, a fatura paga entra como crédito ("Pagamento recebido", "PAGAMENTO TRANSPORTE"): o gasto já veio compra por compra */
    if (t.conta === "CREDIT" && t.tipo === "CREDIT" && norma.includes("pagamento")) continue;
```

por

```js
    /* no cartão, a fatura paga não é entrada: o gasto já veio compra por compra */
    if (t.conta === "CREDIT" && ehPagamentoDaFatura({ tipo: t.tipo, descricao })) continue;
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test testes/cartao.test.js testes/banco.test.js`
Expected: PASS em todos (os testes de `paraBrutos` continuam iguais e verdes).

- [ ] **Step 5: Commit** (só depois do ok do Rafael; ver Global Constraints)

```bash
git add js/cartao.js js/banco.js testes/cartao.test.js
git commit -m "feat: regras do cartão num módulo só (pagamento da fatura, vencimento e dia)"
```

---

### Task 2: Faturas por mês e parcelas futuras

**Files:**
- Modify: `js/cartao.js` (acrescentar no fim)
- Modify: `docs/superpowers/specs/2026-12-03-aba-do-cartao-design.md` (a linha de `projetarParcelas`, ver Step 3)
- Test: `testes/cartao.test.js` (acrescentar)

**Interfaces:**
- Consumes: `ehPagamentoDaFatura`, `mesDaCompra`, `vencimento` (Task 1); `normalizar`, `mesDe`, `somarMeses` de `js/base.js`.
- Produces (em `js/cartao.js`):
  - `tirarParcela(descricao: string) → string` (sem o "2/5" do fim)
  - `projetarParcelas(compras) → compras` (as reais e as projetadas, com `projetada: true`, `id: "<id>:<n>"`)
  - `mesAPagar({ dia, hoje }) → "aaaa-mm"`
  - `faturas(cartao, { dia, hoje }) → [{ mes, vencimento, total, situacao: "passada"|"a pagar"|"futura", oficial: boolean, compras }]`, em ordem de mês, sempre com o mês a pagar
  - `parcelados(cartao, { dia, hoje }) → [{ descricao, valor, n, de, restantes, falta, termina }]`
  - A compra (formato da API, Task 3): `{ id, data, descricao, valor /* positivo */, tipo: "DEBIT"|"CREDIT", fatura: "aaaa-mm"|null, parcela: { n, de }|null }`
  - O cartão: `{ id, nome, limite, disponivel, janelaDe: "aaaa-mm-dd", fechadas: [{ mes, vencimento, fechamento, total, minimo }], compras }`

- [ ] **Step 1: Write the failing tests**

Acrescentar em `testes/cartao.test.js` (o import do topo ganha os nomes novos):

```js
import { tirarParcela, projetarParcelas, mesAPagar, faturas, parcelados } from "../js/cartao.js";

const C = (id, valor, fatura, extra = {}) =>
  ({ id, data: "2026-11-20", descricao: "Loja " + id, valor, tipo: "DEBIT", fatura, parcela: null, ...extra });
const cartao = (compras, extra = {}) =>
  ({ id: "k1", nome: "Nubank", limite: 5000, disponivel: 4000, janelaDe: "2026-09-04", fechadas: [], compras, ...extra });
const HOJE = "2026-12-03";

test("tirarParcela: tira o 'n/m' ou 'n de m' do fim", () => {
  assert.equal(tirarParcela("LOJA X 2/5"), "LOJA X");
  assert.equal(tirarParcela("CURSO 01 DE 10"), "CURSO");
  assert.equal(tirarParcela("COMPRA PARC 3/12"), "COMPRA");
  assert.equal(tirarParcela("Padaria"), "Padaria");
});
test("projetarParcelas: 2/5 em dezembro põe 3/5, 4/5 e 5/5 nos meses seguintes", () => {
  const p = projetarParcelas([C("a", 50, "2026-12", { descricao: "LOJA X 2/5", parcela: { n: 2, de: 5 } })]);
  assert.deepEqual(p.filter(c => c.projetada).map(c => [c.id, c.parcela.n, c.fatura, c.valor]),
    [["a:3", 3, "2027-01", 50], ["a:4", 4, "2027-02", 50], ["a:5", 5, "2027-03", 50]]);
});
test("projetarParcelas: parcela que o banco já mandou não conta duas vezes, mesmo com centavos de diferença", () => {
  const p = projetarParcelas([
    C("a", 50.01, "2026-11", { descricao: "LOJA Y 1/2", parcela: { n: 1, de: 2 } }),
    C("b", 50, "2026-12", { descricao: "LOJA Y 2/2", parcela: { n: 2, de: 2 } }),
  ]);
  assert.equal(p.filter(c => c.projetada).length, 0);
});
test("projetarParcelas: duas compras diferentes na mesma loja projetam as duas (Review Focus 1)", () => {
  const p = projetarParcelas([
    C("a", 100, "2026-12", { descricao: "LOJA 1/3", parcela: { n: 1, de: 3 } }),
    C("b", 40, "2026-12", { descricao: "LOJA 1/3", parcela: { n: 1, de: 3 } }),
  ]);
  assert.deepEqual(p.filter(c => c.projetada).map(c => [c.parcela.n, c.valor]).sort(), [[2, 100], [2, 40], [3, 100], [3, 40]].sort());
});
test("mesAPagar: primeiro vencimento a partir de hoje; sem dia, o mês corrente", () => {
  assert.equal(mesAPagar({ dia: 6, hoje: "2026-12-03" }), "2026-12");
  assert.equal(mesAPagar({ dia: 6, hoje: "2026-12-06" }), "2026-12");
  assert.equal(mesAPagar({ dia: 6, hoje: "2026-12-07" }), "2027-01");
  assert.equal(mesAPagar({ dia: null, hoje: "2026-12-20" }), "2026-12");
});
test("faturas: soma compras, desconta estorno, deixa o pagamento fora e o IOF dentro", () => {
  const f = faturas(cartao([
    C("a", 100, "2026-12"),
    C("b", 30, "2026-12", { tipo: "CREDIT", descricao: "Estorno Loja" }),
    C("c", 2.5, "2026-12", { descricao: "IOF compra internacional" }),
    C("d", 900, "2026-12", { tipo: "CREDIT", descricao: "Pagamento recebido" }),
  ]), { dia: 6, hoje: HOJE });
  const dez = f.find(x => x.mes === "2026-12");
  assert.equal(dez.total, 72.5);
  assert.equal(dez.situacao, "a pagar");
  assert.equal(dez.vencimento, "2026-12-06");
  assert.equal(dez.oficial, false);
  assert.deepEqual(dez.compras.map(c => c.id).sort(), ["a", "b", "c"]);
});
test("faturas: só meses completos da janela; o mês a pagar aparece mesmo vazio (Review Focus 2)", () => {
  const f = faturas(cartao([C("o", 10, "2026-10"), C("n", 20, "2026-11")]), { dia: 6, hoje: HOJE });
  assert.deepEqual(f.map(x => [x.mes, x.situacao, x.total]), [["2026-11", "passada", 20], ["2026-12", "a pagar", 0]]);
});
test("faturas: a fatura fechada do banco vale mais que a soma", () => {
  const f = faturas(cartao([C("n", 300, "2026-11")], {
    fechadas: [{ mes: "2026-11", vencimento: "2026-11-10", fechamento: "2026-11-03", total: 321.09, minimo: 48 }] }), { dia: 10, hoje: HOJE });
  const nov = f.find(x => x.mes === "2026-11");
  assert.equal(nov.total, 321.09);
  assert.equal(nov.oficial, true);
  assert.equal(nov.compras.length, 1);
});
test("faturas: depois do vencimento a fatura vira passada e a próxima é a pagar", () => {
  const f = faturas(cartao([C("d", 10, "2026-12"), C("j", 20, "2027-01")]), { dia: 6, hoje: "2026-12-07" });
  assert.deepEqual(f.map(x => [x.mes, x.situacao]), [["2026-12", "passada"], ["2027-01", "a pagar"]]);
});
test("faturas: sem dia de vencimento, o mês corrente é a pagar e o vencimento fica null", () => {
  const f = faturas(cartao([C("d", 10, "2026-12")]), { dia: null, hoje: HOJE });
  assert.deepEqual(f.map(x => [x.mes, x.situacao, x.vencimento]), [["2026-12", "a pagar", null]]);
});
test("faturas: compra sem mês da fatura cai no mês da data", () => {
  const f = faturas(cartao([C("s", 10, null, { data: "2026-12-01" })]), { dia: 6, hoje: HOJE });
  assert.equal(f.find(x => x.mes === "2026-12").total, 10);
});
test("faturas: estorno maior que as compras deixa o total negativo (Review Focus 3)", () => {
  const f = faturas(cartao([C("e", 20, "2026-12", { tipo: "CREDIT", descricao: "Estorno" })]), { dia: 6, hoje: HOJE });
  assert.equal(f.find(x => x.mes === "2026-12").total, -20);
});
test("faturas e parcelados: cartão sem compras nem fechadas não quebra (Review Focus 4)", () => {
  const velho = { id: "k9", nome: "", limite: null, disponivel: null, janelaDe: "2026-09-04" };
  assert.deepEqual(faturas(velho, { dia: 6, hoje: HOJE }).map(x => [x.mes, x.total]), [["2026-12", 0]]);
  assert.deepEqual(parcelados(velho, { dia: 6, hoje: HOJE }), []);
});
test("parcelados: parcela atual, quantas faltam, quanto falta e quando termina", () => {
  const k = cartao([
    C("p", 50, "2026-12", { descricao: "CURSO 2/5", parcela: { n: 2, de: 5 } }),
    C("v", 30, "2026-11", { descricao: "VELHA 2/2", parcela: { n: 2, de: 2 } }),
  ]);
  assert.deepEqual(parcelados(k, { dia: 6, hoje: HOJE }),
    [{ descricao: "CURSO", valor: 50, n: 2, de: 5, restantes: 4, falta: 200, termina: "2027-03" }]);
  assert.deepEqual(parcelados(k, { dia: 6, hoje: "2026-12-07" }),
    [{ descricao: "CURSO", valor: 50, n: 3, de: 5, restantes: 3, falta: 150, termina: "2027-03" }]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test testes/cartao.test.js`
Expected: FAIL com `does not provide an export named 'tirarParcela'`.

- [ ] **Step 3: Write minimal implementation**

Em `js/cartao.js`, trocar o import do topo por

```js
import { normalizar, mesDe, diasNoMes, somarMeses } from "./base.js";
```

e acrescentar no fim:

```js
const round2 = v => Math.round(v * 100) / 100;
const somar = cs => round2(cs.reduce((t, c) => t + (c.tipo === "CREDIT" ? -c.valor : c.valor), 0));

export const tirarParcela = d => String(d || "").replace(/\s*(parc(ela)?\.?\s*)?\d{1,2}\s*(\/|de)\s*\d{1,2}\s*$/i, "").trim();

/* a mesma compra em meses diferentes: loja sem o "n/m", total de parcelas e valor em reais inteiros
   (a primeira parcela às vezes tem centavos a mais; duas compras na mesma loja quase nunca têm o mesmo valor) */
const chaveCompra = c => normalizar(tirarParcela(c.descricao)) + "|" + c.parcela.de + "|" + Math.round(c.valor);

export function projetarParcelas(compras){
  const ja = new Set(compras.filter(c => c.parcela).map(c => chaveCompra(c) + "|" + c.parcela.n));
  const novas = [];
  for (const c of compras){
    if (!c.parcela || c.tipo !== "DEBIT") continue;
    for (let n = c.parcela.n + 1; n <= c.parcela.de; n++){
      const k = chaveCompra(c) + "|" + n;
      if (ja.has(k)) continue;
      ja.add(k);
      novas.push({ ...c, id: c.id + ":" + n, parcela: { n, de: c.parcela.de },
                   fatura: somarMeses(mesDaCompra(c), n - c.parcela.n), projetada: true });
    }
  }
  return [...compras, ...novas];
}

export function mesAPagar({ dia, hoje }){
  const mes = mesDe(hoje);
  return dia && vencimento(mes, dia) < hoje ? somarMeses(mes, 1) : mes;
}

export function faturas(cartao, { dia = null, hoje }){
  const aPagar = mesAPagar({ dia, hoje });
  /* só mês que os 90 dias cobrem por inteiro: um mês cortado mostraria total errado */
  const primeiro = somarMeses(mesDe(cartao.janelaDe || hoje), 2);
  const porMes = new Map([[aPagar, []]]);
  for (const c of projetarParcelas(cartao.compras || [])){
    if (ehPagamentoDaFatura(c)) continue;
    const m = mesDaCompra(c);
    if (!porMes.has(m)) porMes.set(m, []);
    porMes.get(m).push(c);
  }
  const oficiais = new Map((cartao.fechadas || []).map(f => [f.mes, f]));
  for (const m of oficiais.keys()) if (!porMes.has(m)) porMes.set(m, []);
  return [...porMes.keys()].filter(m => m >= primeiro || m === aPagar).sort().map(mes => {
    const compras = porMes.get(mes).sort((x, y) => (x.data < y.data ? -1 : 1));
    const of = oficiais.get(mes);
    return { mes, vencimento: of?.vencimento || vencimento(mes, dia), total: of ? of.total : somar(compras),
             situacao: mes < aPagar ? "passada" : mes === aPagar ? "a pagar" : "futura", oficial: !!of, compras };
  });
}

export function parcelados(cartao, { dia = null, hoje }){
  const aPagar = mesAPagar({ dia, hoje });
  const grupos = new Map();
  for (const c of projetarParcelas(cartao.compras || [])){
    if (!c.parcela || c.tipo !== "DEBIT") continue;
    const k = chaveCompra(c);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(c);
  }
  const out = [];
  for (const itens of grupos.values()){
    const abertas = itens.filter(c => mesDaCompra(c) >= aPagar).sort((x, y) => x.parcela.n - y.parcela.n);
    if (!abertas.length) continue;
    const atual = abertas[0];
    out.push({ descricao: tirarParcela(atual.descricao) || atual.descricao, valor: atual.valor, n: atual.parcela.n, de: atual.parcela.de,
               restantes: abertas.length, falta: somar(abertas), termina: mesDaCompra(abertas[abertas.length - 1]) });
  }
  return out.sort((x, y) => (x.termina < y.termina ? -1 : 1));
}
```

No spec, trocar a frase de `projetarParcelas`

```
Não cria uma parcela que o banco já mandou: mesma descrição sem o "n/m" do fim, mesmo `de` e mesmo número. O valor fica fora da comparação, porque a primeira parcela às vezes tem centavos de diferença.
```

por

```
Não cria uma parcela que o banco já mandou: mesma descrição sem o "n/m" do fim, mesmo `de`, mesmo número e mesmo valor em reais inteiros. Os centavos ficam fora da comparação, porque a primeira parcela às vezes tem alguns a mais, e o valor inteiro separa duas compras diferentes na mesma loja.
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test testes/cartao.test.js`
Expected: PASS em todos.

- [ ] **Step 5: Commit** (só depois do ok do Rafael)

```bash
git add js/cartao.js testes/cartao.test.js docs/superpowers/specs/2026-12-03-aba-do-cartao-design.md
git commit -m "feat: faturas por mês e parcelas futuras do cartão"
```

---

### Task 3: A função do banco manda o cartão

**Files:**
- Modify: `api/banco.js:5-66`
- Test: `testes/api-banco.test.js`

**Interfaces:**
- Consumes: nada das outras tasks (o servidor não importa `js/cartao.js`).
- Produces: `POST /api/banco` → `{ transacoes, avisos, cartoes }`, com `cartoes` no formato do cartão da Task 2. `janelaDe` = 90 dias antes de hoje.

- [ ] **Step 1: Write the failing tests**

Em `testes/api-banco.test.js`, dentro de `feliz`, acrescentar a rota das faturas (antes de `...extra`):

```js
  "https://api.pluggy.ai/bills": resp({ results: [] }),
```

No teste "autorização vencida vira aviso e o item é pulado", trocar o esperado por:

```js
  assert.deepEqual(j, { transacoes: [], avisos: [{ banco: "Nubank", problema: "autorizacao-vencida" }], cartoes: [] });
```

E acrescentar no fim do arquivo:

```js
test("cartão: busca 90 dias e manda limite, fatura fechada, mês da fatura e parcela", async () => {
  const { f, chamadas } = feliz({
    "https://api.pluggy.ai/accounts": resp({ results: [{ id: "c1", type: "BANK" },
      { id: "c2", type: "CREDIT", name: "Nubank", creditData: { creditLimit: 5000, availableCreditLimit: 4200 } }] }),
    "https://api.pluggy.ai/v2/transactions?accountId=c2": resp({ next: null, results: [
      tx("t3", { amount: 42.9, creditCardMetadata: { billForecastDate: "2026-12", installmentNumber: 2, totalInstallments: 5 } }),
      tx("t4", { date: "2026-10-01T15:00:00.000Z", amount: 10, creditCardMetadata: { billForecastDate: "2026-10-15" } }),
    ] }),
    "https://api.pluggy.ai/bills": resp({ results: [{ id: "b1", dueDate: "2026-11-10", billClosingDate: "2026-11-03",
      totalAmount: 321.09, minimumPaymentAmount: 48.16 }] }),
  });
  const j = await (await responder(pedido(), ENV, f, AGORA)).json();
  assert.ok(chamadas.some(u => u.startsWith("https://api.pluggy.ai/v2/transactions?accountId=c2") && u.includes("dateFrom=2026-09-03")));
  assert.ok(chamadas.some(u => u.startsWith("https://api.pluggy.ai/v2/transactions?accountId=c1") && u.includes("dateFrom=2026-10-23")));
  assert.deepEqual(j.transacoes.map(t => t.id), ["t1", "t2", "t3"], "compra do cartão de antes dos 40 dias não vai para a conferência");
  assert.deepEqual(j.cartoes, [{ id: "c2", nome: "Nubank", limite: 5000, disponivel: 4200, janelaDe: "2026-09-03",
    fechadas: [{ mes: "2026-11", vencimento: "2026-11-10", fechamento: "2026-11-03", total: 321.09, minimo: 48.16 }],
    compras: [
      { id: "t3", data: "2026-12-01", descricao: "Loja t3", valor: 42.9, tipo: "DEBIT", fatura: "2026-12", parcela: { n: 2, de: 5 } },
      { id: "t4", data: "2026-10-01", descricao: "Loja t4", valor: 10, tipo: "DEBIT", fatura: null, parcela: null },
    ] }]);
});
test("cartão: /bills com erro não derruba a resposta", async () => {
  const { f } = feliz({ "https://api.pluggy.ai/bills": resp({}, 500) });
  const r = await responder(pedido(), ENV, f, AGORA);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.transacoes.length, 3);
  assert.deepEqual(j.cartoes.map(c => [c.id, c.nome, c.limite, c.fechadas]), [["c2", "", null, []]]);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test testes/api-banco.test.js`
Expected: FAIL nos dois testes novos (`cartoes` é `undefined`) e no da autorização vencida (falta `cartoes: []`).

- [ ] **Step 3: Write minimal implementation**

Em `api/banco.js`, trocar a função `janela` por:

```js
const diaAtras = (agora, n) => dataBR(new Date(agora - n * DIA).toISOString());

function janela(desde, agora){
  const pedido = /^\d{4}-\d{2}-\d{2}$/.test(desde || "") ? desde : diaAtras(agora, PADRAO_DIAS);
  return { from: pedido < diaAtras(agora, MAX_DIAS) ? diaAtras(agora, MAX_DIAS) : pedido, to: diaAtras(agora, 0) };
}
```

Logo depois de `const { from, to } = janela(corpo?.desde, agora);`, acrescentar:

```js
    const longe = diaAtras(agora, MAX_DIAS);   /* o cartão vem com 90 dias para fechar as faturas inteiras */
```

Logo depois da função `pegar`, acrescentar:

```js
    /* faturas fechadas (só alguns bancos mandam); sem elas o app soma as compras */
    const fechadasDe = async id => {
      try {
        return ((await pegar("/bills?accountId=" + encodeURIComponent(id))).results || []).map(b => ({
          mes: dataBR(b.dueDate).slice(0, 7), vencimento: dataBR(b.dueDate),
          fechamento: b.billClosingDate ? dataBR(b.billClosingDate) : null,
          total: Number(b.totalAmount) || 0, minimo: b.minimumPaymentAmount ?? null }));
      } catch (e){ console.error("banco: faturas", e.message); return []; }
    };
```

Trocar `const transacoes = [], avisos = [];` por `const transacoes = [], avisos = [], cartoes = [];` e o laço das contas por:

```js
      for (const c of contas.filter(c => c.type === "BANK" || c.type === "CREDIT")){
        const credito = c.type === "CREDIT", compras = [];
        /* o /transactions antigo dá 410 para aplicação nova: o v2 pagina por cursor, e `next` já vem pronto para colar */
        let q = `?accountId=${encodeURIComponent(c.id)}&dateFrom=${credito ? longe : from}&dateTo=${to}`;
        for (let n = 0; q && n < MAX_PAGINAS; n++){
          const p = await pegar("/v2/transactions" + q);
          for (const t of p.results || []){
            const b = { id: t.id, data: dataBR(t.date), descricao: t.description || t.descriptionRaw || "",
                        valor: Math.abs(Number(t.amount) || 0), tipo: t.type };
            if (b.data >= from) transacoes.push({ ...b, conta: c.type });   /* a conferência continua só com a janela pedida */
            if (credito){
              const m = t.creditCardMetadata || {};
              compras.push({ ...b, fatura: /^\d{4}-\d{2}$/.test(m.billForecastDate || "") ? m.billForecastDate : null,
                             parcela: m.totalInstallments > 1 ? { n: Number(m.installmentNumber), de: Number(m.totalInstallments) } : null });
            }
          }
          q = p.next ? "?" + p.next.split("?").pop() : null;
        }
        if (credito) cartoes.push({ id: c.id, nome: c.name || "", limite: c.creditData?.creditLimit ?? null,
          disponivel: c.creditData?.availableCreditLimit ?? null, janelaDe: longe, fechadas: await fechadasDe(c.id), compras });
      }
```

E o retorno passa a ser `return json(200, { transacoes, avisos, cartoes });`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test testes/api-banco.test.js`
Expected: PASS em todos, inclusive "caso feliz" (as transações continuam com só seis campos) e "desde: … nunca passa de 90 dias".

- [ ] **Step 5: Commit** (só depois do ok do Rafael)

```bash
git add api/banco.js testes/api-banco.test.js
git commit -m "feat: função do banco manda limite, faturas e parcelas do cartão"
```

---

### Task 4: Tela do Cartão e o caminho até ela

**Files:**
- Create: `js/telas/cartao.js`
- Modify: `js/navegacao.js:3`, `js/telas/mais.js:5-14`, `js/icones.js` (objeto `UI`), `sw.js:6-14`
- Test: `testes/tela-cartao.test.js` (novo), `testes/navegacao.test.js`, `testes/mais.test.js`, `testes/icones.test.js`, `testes/sw.test.js`

**Interfaces:**
- Consumes: `faturas`, `parcelados`, `diaPadrao` (Tasks 1 e 2); `esc`, `din`, `rotuloMes`, `abrevMes` de `js/formato.js`. (`iconeUI` só em `js/telas/mais.js`, que já importa.)
- Produces:
  - `telaCartao({ copia, venc, hoje, agora, logado, msg, editando }) → string HTML`, em que `copia` vem de `lerCopia` (ou `null`), `venc` é `{ [idDoCartao]: dia }`, `editando` é o id do cartão com o campo do dia aberto (ou `null`)
  - `rotuloVence(venc: "aaaa-mm-dd", hoje) → { txt, grave }`
  - `haQuanto(em: number, agora: number) → string`
  - Ações na tela: `data-acao="atualizar-cartao"`, `data-acao="dia-cartao" data-id="<id>"`, campo `input[data-venc="<id>"]`
  - `telaMais({ cartao = false } = {})`; `SUBTELAS` com `"cartao"`; ícone `cartao`

- [ ] **Step 1: Write the failing tests**

Criar `testes/tela-cartao.test.js`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { telaCartao, rotuloVence, haQuanto } from "../js/telas/cartao.js";
import { brl } from "../js/formato.js";

const HOJE = "2026-12-03", AGORA = Date.parse("2026-12-03T15:00:00Z");
const C = (id, valor, fatura, extra = {}) =>
  ({ id, data: "2026-11-20", descricao: "Loja " + id, valor, tipo: "DEBIT", fatura, parcela: null, ...extra });
const copia = cartoes => ({ versao: 1, em: AGORA - 2 * 3600e3, cartoes });
const nubank = { id: "k1", nome: "Nubank", limite: 5000, disponivel: 4000, janelaDe: "2026-09-04", fechadas: [],
  compras: [C("a", 100, "2026-12"), C("p", 50, "2026-12", { descricao: "CURSO 2/3", parcela: { n: 2, de: 3 } })] };
const inter = { id: "k2", nome: "", limite: null, disponivel: null, janelaDe: "2026-09-04",
  fechadas: [{ mes: "2026-11", vencimento: "2026-11-10", fechamento: "2026-11-03", total: 321.09, minimo: 48 }],
  compras: [C("i", 20, "2026-12")] };
const base = { hoje: HOJE, agora: AGORA, logado: true, msg: "", editando: null };

test("rotuloVence: dias que faltam, alerta a 2 dias ou menos, e venceu", () => {
  assert.deepEqual(rotuloVence("2026-12-06", HOJE), { txt: "vence 06/12, em 3 dias", grave: false });
  assert.deepEqual(rotuloVence("2026-12-05", HOJE), { txt: "vence 05/12, em 2 dias", grave: true });
  assert.deepEqual(rotuloVence("2026-12-04", HOJE), { txt: "vence 04/12, amanhã", grave: true });
  assert.deepEqual(rotuloVence("2026-12-03", HOJE), { txt: "vence hoje", grave: true });
  assert.deepEqual(rotuloVence("2026-12-01", HOJE), { txt: "venceu dia 1", grave: true });
});
test("haQuanto: agora, minutos, horas e dias", () => {
  assert.equal(haQuanto(AGORA - 20e3, AGORA), "agora");
  assert.equal(haQuanto(AGORA - 5 * 60e3, AGORA), "há 5 min");
  assert.equal(haQuanto(AGORA - 2 * 3600e3, AGORA), "há 2 h");
  assert.equal(haQuanto(AGORA - 3 * 864e5, AGORA), "há 3 dias");
});
test("sem cópia: logado pede Buscar agora; deslogado leva para a conta", () => {
  assert.match(telaCartao({ ...base, copia: null, venc: {} }), /Ainda não busquei seu cartão[\s\S]*data-acao="atualizar-cartao"/);
  const fora = telaCartao({ ...base, copia: null, venc: {}, logado: false });
  assert.match(fora, /data-aba="conta"/);
  assert.doesNotMatch(fora, /data-acao="atualizar-cartao"/);
});
test("A pagar: valor e vencimento de cada cartão, nome vazio vira Cartão 2, total dos dois", () => {
  const h = telaCartao({ ...base, copia: copia([nubank, inter]), venc: { k1: 6 } });
  assert.match(h, /Nubank/);
  assert.match(h, /Cartão 2/);
  assert.match(h, /vence 06\/12, em 3 dias/);   /* Nubank: dia que o Rafael informou */
  assert.match(h, /vence 10\/12, em 7 dias/);   /* Inter: dia da última fatura fechada */
  assert.ok(h.includes(brl(150)), "Nubank: 100 + parcela de 50");
  assert.ok(h.includes(brl(170)), "total dos dois cartões");
});
test("sem dia de vencimento pede o dia; tocar na data abre o campo com o dia atual", () => {
  assert.match(telaCartao({ ...base, copia: copia([nubank]), venc: {} }), /Em que dia vence\?[\s\S]*data-venc="k1"/);
  assert.match(telaCartao({ ...base, copia: copia([nubank]), venc: { k1: 6 }, editando: "k1" }), /data-venc="k1" value="6"/);
});
test("limite só de quem tem; faturas com etiqueta e valor do banco; parcelado; rodapé", () => {
  const h = telaCartao({ ...base, copia: copia([nubank, inter]), venc: { k1: 6 } });
  assert.match(h, /livres de/);
  assert.equal(h.match(/class="cc-limite"/g).length, 1);
  for (const s of ["passada", "a-pagar", "futura"]) assert.match(h, new RegExp(`data-sit="${s}"`));
  assert.match(h, /valor do banco/);
  assert.match(h, /parcela 2 de 3/);
  assert.match(h, /cc-prevista/);
  assert.match(h, /Atualizado há 2 h/);
  assert.match(h, /data-acao="atualizar-cartao"/);
});
test("cartão sem compras: a fatura a pagar diz Nada nesta fatura (Review Focus 2)", () => {
  const h = telaCartao({ ...base, copia: copia([{ ...nubank, compras: [] }]), venc: { k1: 6 } });
  assert.match(h, /Nada nesta fatura/);
});
test("descrição do banco sai escapada (Review Focus 5)", () => {
  const h = telaCartao({ ...base, copia: copia([{ ...nubank, nome: 'A"B', compras: [C("x", 10, "2026-12", { descricao: "<b>Loja</b>" })] }]), venc: { k1: 6 } });
  assert.ok(h.includes("&lt;b&gt;Loja&lt;/b&gt;"));
  assert.ok(!h.includes("<b>Loja</b>"));
  assert.ok(h.includes("A&quot;B"));
});
test("deslogado com cópia: mostra a cópia e leva para entrar", () => {
  const h = telaCartao({ ...base, copia: copia([nubank]), venc: { k1: 6 }, logado: false });
  assert.match(h, /Nubank/);
  assert.match(h, /Entre para atualizar/);
  assert.doesNotMatch(h, /data-acao="atualizar-cartao"/);
});
test("mensagem de erro e cópia sem cartão", () => {
  assert.match(telaCartao({ ...base, copia: copia([nubank]), venc: {}, msg: "Não consegui atualizar agora." }), /Não consegui atualizar agora\./);
  assert.match(telaCartao({ ...base, copia: copia([]), venc: {} }), /Nenhum cartão de crédito/);
});
```

Em `testes/navegacao.test.js`, acrescentar:

```js
test("Cartão é sub-tela do Mais", () => {
  assert.equal(abaValida("cartao"), "cartao");
  assert.equal(posicaoNaBarra("cartao"), 4);
});
```

Em `testes/mais.test.js`, acrescentar:

```js
test("Mais só mostra o Cartão quando a função do banco está ligada", () => {
  assert.match(telaMais({ cartao: true }), /data-aba="cartao"/);
  assert.doesNotMatch(telaMais(), /data-aba="cartao"/);
});
```

Em `testes/icones.test.js`, no teste "ícones da interface existem e não roubam o toque", acrescentar `"cartao"` à lista de nomes.

Em `testes/sw.test.js`, no teste da lista `BASE`, acrescentar depois de `assert.ok(base.includes("/js/banco.js"));`:

```js
  assert.ok(base.includes("/js/cartao.js") && base.includes("/js/telas/cartao.js"));
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test testes/tela-cartao.test.js testes/navegacao.test.js testes/mais.test.js testes/icones.test.js testes/sw.test.js`
Expected: FAIL: `Cannot find module` para `js/telas/cartao.js`, e falhas nos testes novos de navegação, Mais, ícone e `sw.js`.

- [ ] **Step 3: Write minimal implementation**

Criar `js/telas/cartao.js`:

```js
/* Cartão: a fatura a pagar de cada cartão, limite, faturas por mês e parcelas. Só HTML; as contas ficam em ../cartao.js */
import { esc, din, rotuloMes, abrevMes } from "../formato.js";
import { faturas, parcelados, diaPadrao } from "../cartao.js";

const nomeDe = (c, i) => String(c.nome || "").trim() || "Cartão " + (i + 1);
const dm = iso => iso.slice(8) + "/" + iso.slice(5, 7);
const diasAte = (iso, hoje) => Math.round((Date.parse(iso) - Date.parse(hoje)) / 864e5);

export function rotuloVence(venc, hoje){
  const d = diasAte(venc, hoje);
  if (d < 0) return { txt: "venceu dia " + Number(venc.slice(8)), grave: true };
  if (d === 0) return { txt: "vence hoje", grave: true };
  return { txt: `vence ${dm(venc)}, ${d === 1 ? "amanhã" : "em " + d + " dias"}`, grave: d <= 2 };
}

export function haQuanto(em, agora){
  const min = Math.floor((agora - em) / 60e3);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `há ${h} h` : `há ${Math.floor(h / 24)} dia${h < 48 ? "" : "s"}`;
}

const campoDia = (id, nome, dia) => `<label class="cc-dia">Em que dia vence?
  <input type="number" inputmode="numeric" min="1" max="31" data-venc="${esc(id)}"${dia ? ` value="${dia}"` : ""} aria-label="Dia do vencimento do ${esc(nome)}"></label>`;

const linhaCompra = c => `<div class="cc-compra${c.projetada ? " cc-prevista" : ""}"><span class="cc-data">${dm(c.data)}</span>
  <span class="cc-desc">${esc(c.descricao)}${c.parcela ? ` <span class="tag">${c.parcela.n}/${c.parcela.de}</span>` : ""}</span>
  <span class="cc-v">${din(c.valor, c.tipo === "CREDIT" ? "−" : "")}</span></div>`;

export function telaCartao({ copia, venc = {}, hoje, agora, logado, msg = "", editando = null }){
  const aviso = msg ? `<p class="sub cc-aviso">${esc(msg)}</p>` : "";
  if (!copia) return `<section class="convite"><h2>Ainda não busquei seu cartão</h2>${aviso}${logado
    ? `<button class="btn btn-forte" type="button" data-acao="atualizar-cartao">Buscar agora</button>`
    : `<p>Entre na sua conta para ver o cartão.</p><button class="btn btn-forte" type="button" data-acao="ir" data-aba="conta">Conta e nuvem</button>`}</section>`;

  const rodape = `<div class="cc-rodape"><small>Atualizado ${haQuanto(copia.em, agora)}</small>${logado
    ? `<button class="btn" type="button" data-acao="atualizar-cartao">Atualizar</button>`
    : `<button class="btn" type="button" data-acao="ir" data-aba="conta">Entre para atualizar</button>`}</div>`;
  if (!copia.cartoes.length) return `${aviso}<section class="convite"><h2>Nenhum cartão de crédito</h2>
    <p>O Meu Pluggy não mandou nenhum cartão.</p></section>${rodape}`;

  const cs = copia.cartoes.map((c, i) => {
    const dia = venc[c.id] || diaPadrao(c);
    const fats = faturas(c, { dia, hoje });
    return { c, nome: nomeDe(c, i), dia, fats, aPagar: fats.find(f => f.situacao === "a pagar"), parc: parcelados(c, { dia, hoje }) };
  });

  const blocos = cs.map(x => {
    const v = x.aPagar.vencimento && editando !== x.c.id ? rotuloVence(x.aPagar.vencimento, hoje) : null;
    return `<div class="cc-pagar"><span class="cc-nome">${esc(x.nome)}</span>
      <span class="cc-valor">${x.aPagar.total ? din(x.aPagar.total) : "Nada nesta fatura"}</span>
      ${v ? `<button type="button" class="cc-vence" data-t="${v.grave ? "grave" : ""}" data-acao="dia-cartao" data-id="${esc(x.c.id)}">${v.txt}</button>`
          : campoDia(x.c.id, x.nome, x.dia)}</div>`;
  }).join("");
  const total = cs.length > 1 ? `<p class="cc-total">Total a pagar: ${din(cs.reduce((t, x) => t + x.aPagar.total, 0))}</p>` : "";

  const limites = cs.filter(x => x.c.limite).map(x => {
    const livre = x.c.disponivel ?? x.c.limite;
    const usado = Math.min(100, Math.max(0, (x.c.limite - livre) / x.c.limite * 100));
    return `<div class="cc-limite"><div class="cc-limite-txt"><span>${esc(x.nome)}</span><small>${din(livre)} livres de ${din(x.c.limite)}</small></div>
      <div class="cc-barra"><i style="width:${usado.toFixed(1)}%"></i></div></div>`;
  });

  const meses = [...new Set(cs.flatMap(x => x.fats.map(f => f.mes)))].sort();
  const linhas = meses.map(m => {
    const doMes = cs.map(x => ({ x, f: x.fats.find(f => f.mes === m) })).filter(o => o.f);
    const sit = doMes.some(o => o.f.situacao === "a pagar") ? "a pagar" : doMes[0].f.situacao;
    return `<details class="cc-mes"${sit === "a pagar" ? " open" : ""}>
      <summary><span class="cc-mes-nome">${rotuloMes(m)}</span><span class="tag" data-sit="${sit.replace(" ", "-")}">${sit}</span>
        <span class="cc-mes-totais">${doMes.map(o => `${esc(o.x.nome)} ${din(o.f.total)}${o.f.oficial ? ` <em class="cc-oficial">valor do banco</em>` : ""}`).join(" · ")}</span></summary>
      ${doMes.map(o => `<div class="cc-compras"><h3>${esc(o.x.nome)}</h3>${o.f.compras.length
        ? o.f.compras.map(linhaCompra).join("") : `<p class="sub">Nada nesta fatura</p>`}</div>`).join("")}
    </details>`;
  }).join("");

  const parc = cs.flatMap(x => x.parc.map(p => ({ ...p, nome: x.nome })));
  const parcelado = parc.length ? `<section class="cartao"><h2>Parcelado <small>falta ${din(parc.reduce((t, p) => t + p.falta, 0))}</small></h2>
    ${parc.map(p => `<div class="cc-parc"><span class="cc-desc">${esc(p.descricao)}
      <small>${esc(p.nome)} · parcela ${p.n} de ${p.de} · termina em ${abrevMes(p.termina)}</small></span>
      <span class="cc-v">${din(p.valor)}<small>faltam ${p.restantes} × ${din(p.valor)} = ${din(p.falta)}</small></span></div>`).join("")}
  </section>` : "";

  return `${aviso}
    <section class="cartao"><h2>A pagar</h2><div class="cc-pagar-lista">${blocos}</div>${total}</section>
    ${limites.length ? `<section class="cartao"><h2>Limite</h2>${limites.join("")}</section>` : ""}
    <section class="cartao"><h2>Faturas</h2>${linhas}</section>
    ${parcelado}
    ${rodape}`;
}
```

Em `js/navegacao.js`:

```js
export const SUBTELAS = ["economizar", "metas", "importar", "conta", "cartao"];
```

Em `js/telas/mais.js`, trocar a lista e `telaMais` por:

```js
const ITENS = [
  { alvo: 'data-acao="ir" data-aba="economizar"', ic: "economizar", t: "Economizar",       s: "Onde dá para cortar" },
  { alvo: 'data-acao="ir" data-aba="metas"',      ic: "metas",      t: "Metas",            s: "Limites por categoria" },
  { alvo: 'data-acao="ir" data-aba="cartao"',     ic: "cartao",     t: "Cartão",           s: "Faturas e parcelas", banco: true },
  { alvo: 'data-acao="ir" data-aba="importar"',   ic: "importar",   t: "Importar extrato", s: "Arquivo do banco" },
  { alvo: 'data-acao="csv"',                      ic: "planilha",   t: "Baixar planilha",  s: "CSV de tudo" },
  { alvo: 'data-acao="ir" data-aba="conta"',      ic: "nuvem",      t: "Conta e nuvem",    s: "E-mail e sincronia" },
];

/* o Cartão só aparece com a função do banco ligada: no servidor local ou sem chaves não há o que mostrar */
export const telaMais = ({ cartao = false } = {}) => `<div class="menu">${ITENS.filter(i => !i.banco || cartao).map(i =>
  `<button type="button" class="menu-it" ${i.alvo}><span class="menu-ic">${iconeUI(i.ic, 20)}</span><span class="menu-txt"><b>${i.t}</b><small>${i.s}</small></span>${iconeUI("seta", 16)}</button>`).join("")}</div>`;
```

Em `js/icones.js`, no objeto `UI`, depois de `metas`:

```js
  cartao:        '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h3"/>',
```

Em `sw.js`: `const CACHE = "painel-v6";` e, na lista `BASE`, acrescentar `"/js/cartao.js"` na linha de `/js/banco.js` e `"/js/telas/cartao.js"` na linha das telas:

```js
  "/js/painel.js", "/js/base.js", "/js/banco.js", "/js/cartao.js", "/js/config.js", "/js/fixas.js", "/js/juntar.js",
  ...
  "/js/telas/inicio.js", "/js/telas/extrato.js", "/js/telas/mais.js", "/js/telas/periodo.js", "/js/telas/cartao.js",
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: PASS em todos (os 133 antigos e os novos).

- [ ] **Step 5: Commit** (só depois do ok do Rafael)

```bash
git add js/telas/cartao.js js/navegacao.js js/telas/mais.js js/icones.js sw.js testes/tela-cartao.test.js testes/navegacao.test.js testes/mais.test.js testes/icones.test.js testes/sw.test.js
git commit -m "feat: tela do Cartão no menu Mais"
```

---

### Task 5: Ligar a aba ao app

**Files:**
- Modify: `js/painel.js` (imports, `ui`, chaves, `buscarDoBanco`, `TITULOS`, `SEM_PERIODO`, `TELAS`, cliques, `change`, `sair`, `entrou`)
- Modify: `index.html` (CSS antes de `</style>`)
- Test: `npm test` + conferência na tela local (painel.js não tem teste de unidade: mexe no DOM)

**Interfaces:**
- Consumes: `telaCartao` (Task 4), `lerCopia`, `diaValido`, `VERSAO_COPIA` (Task 1), `telaMais({ cartao })` (Task 4), `r.cartoes` de `/api/banco` (Task 3).
- Produces: `localStorage["sobrou:cartao"] = { versao: 1, em, cartoes }` e `localStorage["sobrou:cartaoVenc"] = { [id]: dia }`; `buscarDoBanco(manual = false, conferir = true)`.

- [ ] **Step 1: Imports, estado e chaves**

No topo de `js/painel.js`, depois do import de `./telas/periodo.js`:

```js
import { telaCartao } from "./telas/cartao.js";
```

e depois do import de `./banco.js`:

```js
import { lerCopia, diaValido, VERSAO_COPIA } from "./cartao.js";
```

Em `let ui = { … }`, acrescentar `cartaoMsg:"", editarDia:null` no fim do objeto. Depois de `const CHAVE_BANCO = "sobrou:bancoEm";`:

```js
const CHAVE_CARTAO = "sobrou:cartao", CHAVE_VENC = "sobrou:cartaoVenc";   /* só neste aparelho, nunca na nuvem */
```

- [ ] **Step 2: A busca guarda o cartão e sabe atualizar sem abrir a conferência**

Trocar `buscarDoBanco` inteira por:

```js
/* busca o extrato no banco; automática respeita 6h por aparelho, manual (botão) não.
   conferir = false: veio do Atualizar do Cartão, só atualiza a cópia do cartão */
async function buscarDoBanco(manual = false, conferir = true){
  if (bancoDesligado || buscandoBanco || !usuario || !navigator.onLine) return;
  const agora = Date.now();
  if (!manual && !deveBuscar(lerLocal(CHAVE_BANCO), agora)) return;
  buscandoBanco = true;
  gravarLocal(CHAVE_BANCO, agora);   /* grava mesmo se falhar: não repete a cada abertura */
  try {
    const r = await nuvem.buscarBanco();
    /* a busca automática só redesenha o Início e o Cartão: redesenhar a Importar apagaria um extrato colado */
    if (r.erro === "nao-configurado"){
      bancoDesligado = true; ui.bancoBrutos = null; ui.bancoMsg = "";
      const saiu = ui.aba === "cartao";
      if (saiu) ui.aba = "inicio";
      if (manual || saiu || ui.aba === "inicio") render();
      return;
    }
    if (r.erro === "nao-autorizado") return;
    if (r.erro){
      ui.bancoMsg = r.mensagem || "Não consegui falar com o banco agora.";
      ui.cartaoMsg = "Não consegui atualizar agora.";
      if (manual){ torrada(ui.bancoMsg); render(); }
      else if (ui.aba === "cartao") render();
      return;
    }
    ui.bancoMsg = (r.avisos || []).map(a => `A autorização do ${a.banco} venceu. Renove no Meu Pluggy.`).join(" ");
    ui.cartaoMsg = "";
    if (Array.isArray(r.cartoes)) gravarLocal(CHAVE_CARTAO, { versao: VERSAO_COPIA, em: agora, cartoes: r.cartoes });
    ui.bancoBrutos = paraBrutos(r.transacoes);
    if (manual && conferir){
      if (novosDoBanco()){ ui.lote = loteDoBanco(); window.scrollTo({ top: 0, behavior: "smooth" }); }
      else torrada("Nada novo no banco.");
    } else if (manual) torrada("Cartão atualizado.");
    if (manual || ui.aba === "inicio" || ui.aba === "cartao") render();
  } finally { buscandoBanco = false; }
}
```

- [ ] **Step 3: Título, período e a tela**

```js
const TITULOS = { inicio:"Olá", extrato:"Extrato", fixas:"Fixas", mais:"Mais", economizar:"Economizar", metas:"Metas", importar:"Importar extrato", conta:"Conta e nuvem", cartao:"Cartão" };
const SEM_PERIODO = ["mais", "conta", "importar", "cartao"];
```

Em `TELAS`, trocar `mais: () => telaMais(),` por `mais: () => telaMais({ cartao: !bancoDesligado }),` e acrescentar depois de `conta:`:

```js
  cartao:     () => voltarMais() + telaCartao({ copia: lerCopia(lerLocal(CHAVE_CARTAO)), venc: lerLocal(CHAVE_VENC) || {}, hoje: hoje(),
                                                agora: Date.now(), logado: !!usuario, msg: [ui.cartaoMsg, ui.bancoMsg].filter(Boolean).join(" "),
                                                editando: ui.editarDia }),
```

- [ ] **Step 4: Cliques, dia do vencimento, entrar e sair**

No `switch (a)` do `document.addEventListener("click", …)`, depois de `case "buscar-banco": …`:

```js
    case "atualizar-cartao":
      if (!navigator.onLine){ ui.cartaoMsg = "Não consegui atualizar agora."; render(); }
      else buscarDoBanco(true, false);
      break;
    case "dia-cartao":
      ui.editarDia = alvo.dataset.id; render();
      document.querySelector(`[data-venc="${CSS.escape(alvo.dataset.id)}"]`)?.focus();
      break;
```

No começo de `document.addEventListener("change", ev => {`, antes do comentário da revisão do extrato:

```js
  /* dia do vencimento do cartão: só neste aparelho; o banco não manda o da fatura aberta */
  const vd = ev.target.closest("[data-venc]");
  if (vd){
    const dia = diaValido(vd.value);
    if (!dia){ vd.setAttribute("aria-invalid", "true"); return; }
    const v = lerLocal(CHAVE_VENC) || {};
    v[vd.dataset.venc] = dia;
    gravarLocal(CHAVE_VENC, v);
    ui.editarDia = null;
    render();
    return;
  }
```

No `case "sair":`, trocar `if (ui.aba === "conta") render();` por `if (ui.aba === "conta" || ui.aba === "cartao") render();`.

Em `entrou()`, trocar a linha do `render()` por:

```js
  if (ui.aba === "conta" || ui.aba === "cartao" || (ui.aba === "importar" && !ui.lote && !$("#txt-extrato")?.value)) render();
```

- [ ] **Step 5: CSS**

Em `index.html`, logo antes de `</style>`:

```css
/* aba do Cartão (.cartao já é o bloco de seção: aqui o prefixo é cc-) */
.cc-pagar-lista{display:grid;gap:10px;margin-top:12px}
.cc-pagar{display:grid;grid-template-columns:1fr auto;align-items:baseline;gap:2px 12px;padding:12px 14px;border:1px solid var(--linha);border-radius:14px;background:var(--superficie-2)}
.cc-nome{font-weight:600}
.cc-valor{font-family:var(--fonte-num);font-size:22px;text-align:right}
.cc-vence,.cc-dia{grid-column:1/-1;justify-self:start;color:var(--tinta-3);background:none;border:0;padding:0;font:inherit;font-size:13px}
.cc-vence{cursor:pointer;text-decoration:underline dotted;text-underline-offset:3px}
.cc-vence[data-t="grave"]{color:var(--grave)}
.cc-dia input{width:64px;margin-left:6px}
.cc-dia input[aria-invalid="true"]{outline:2px solid var(--grave)}
.cc-total{margin:12px 0 0;text-align:right;color:var(--tinta-2)}
.cc-limite{margin-top:12px}
.cc-limite-txt{display:flex;justify-content:space-between;gap:12px;font-size:14px}
.cc-limite-txt small{color:var(--tinta-3)}
.cc-barra{height:6px;margin-top:6px;border-radius:99px;background:var(--linha);overflow:hidden}
.cc-barra i{display:block;height:100%;background:var(--marca)}
.cc-mes{border-top:1px solid var(--linha);padding:10px 0}
.cc-mes summary{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;cursor:pointer;list-style:none}
.cc-mes summary::-webkit-details-marker{display:none}
.cc-mes-nome{font-weight:600;text-transform:capitalize}
.cc-mes-totais{flex-basis:100%;font-size:13px;color:var(--tinta-2)}
.cc-mes .tag,.cc-desc .tag{font-size:11px;padding:1px 8px;border-radius:99px;background:var(--superficie-2);color:var(--tinta-3)}
.cc-mes .tag[data-sit="a-pagar"]{background:var(--marca-suave);color:var(--marca-tinta)}
.cc-oficial{font-style:normal;font-size:11px;color:var(--bom)}
.cc-compras h3{margin:10px 0 4px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--tinta-3)}
.cc-compra,.cc-parc{display:flex;gap:10px;align-items:baseline;padding:6px 0;font-size:14px}
.cc-data{color:var(--tinta-3);font-size:12px;min-width:3.2em}
.cc-desc{flex:1;min-width:0}
.cc-desc small,.cc-v small{display:block;font-size:12px;color:var(--tinta-3)}
.cc-v{text-align:right;white-space:nowrap}
.cc-prevista{opacity:.6}
.cc-rodape{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:18px 2px 0;color:var(--tinta-3)}
.cc-aviso{color:var(--alerta)}
```

- [ ] **Step 6: Run the tests**

Run: `npm test`
Expected: PASS em todos.

- [ ] **Step 7: Conferir na tela local**

Subir o servidor local (configuração `painel` de `.claude/launch.json`, porta 4173) e abrir `http://localhost:4173` no navegador embutido. Sem login, a busca do banco não roda e `bancoDesligado` fica `false`, então o item Cartão aparece. Colocar uma cópia de exemplo e abrir a aba:

```js
localStorage.setItem("sobrou:cartao", JSON.stringify({ versao: 1, em: Date.now() - 2 * 3600e3, cartoes: [
  { id: "k1", nome: "Nubank", limite: 5000, disponivel: 4000, janelaDe: "2026-09-04", fechadas: [], compras: [
    { id: "a", data: "2026-11-28", descricao: "Mercado", valor: 100, tipo: "DEBIT", fatura: "2026-12", parcela: null },
    { id: "p", data: "2026-11-20", descricao: "CURSO 2/3", valor: 50, tipo: "DEBIT", fatura: "2026-12", parcela: { n: 2, de: 3 } } ] },
  { id: "k2", nome: "", limite: 3000, disponivel: 2500, janelaDe: "2026-09-04",
    fechadas: [{ mes: "2026-11", vencimento: "2026-11-10", fechamento: "2026-11-03", total: 321.09, minimo: 48 }],
    compras: [{ id: "i", data: "2026-11-25", descricao: "Uber", valor: 20, tipo: "DEBIT", fatura: "2026-12", parcela: null }] } ] }));
localStorage.setItem("painel-dinheiro:ui", JSON.stringify({ aba: "cartao", periodo: null }));
location.reload();
```

Expected:
- título "Cartão", sem o seletor de período, com o botão "← Mais";
- "Em que dia vence?" no Nubank: digitar 6 e sair do campo mostra "vence 06/12, …"; tocar na data abre o campo de novo; digitar 40 marca o campo e não salva;
- Inter (nome vazio) aparece como "Cartão 2", com "vence 10/12, …";
- faturas de novembro (com "valor do banco"), dezembro (a pagar) e janeiro (parcela 3/3 mais apagada);
- Parcelado com o CURSO;
- "Atualizado há 2 h" e "Entre para atualizar" (sem login);
- o botão de esconder valores esconde os R$ da aba;
- nenhum erro no console.

Depois, apagar a cópia de exemplo: `localStorage.removeItem("sobrou:cartao"); localStorage.removeItem("sobrou:cartaoVenc");`.

- [ ] **Step 8: Commit** (só depois do ok do Rafael)

```bash
git add js/painel.js index.html
git commit -m "feat: aba do Cartão ligada à busca do banco e guardada no aparelho"
```

---

### Task 6: Conferir com os dados reais (pré-visualização)

Sem código. Só com o ok do Rafael na hora, para cada passo.

- [ ] **Step 1:** Com o ok do Rafael, `git push -u origin feat/aba-do-cartao` e `"$APPDATA/npm/vercel.cmd" deploy` (pré-visualização, não produção). As variáveis do Pluggy já valem para Preview.
- [ ] **Step 2:** O Rafael entra na pré-visualização (link mágico, já liberado para `painel-do-meu-dinheiro-*-rafaangelaos-projects.vercel.app`) e toca em Mais → Cartão → Buscar agora.
- [ ] **Step 3:** Conferir junto com ele:
  - o nome dos dois cartões (se vierem vazios, aparecem como "Cartão 1" e "Cartão 2" — anotar como ponto menor);
  - a fatura de dezembro do Nubank vence em 06/12 depois que ele informar o dia 6 (confirma que o mês da fatura é o do vencimento);
  - o Inter mostra "vence 10/12" sem ele informar nada;
  - o valor da fatura a pagar de cada cartão contra o app do banco (diferença pequena de juros ou IOF é o risco já escrito no spec);
  - a conferência do extrato continua sem compras de mais de 40 dias.
- [ ] **Step 4:** Registrar no ledger o que bateu e o que não bateu. Produção (`vercel deploy --prod`) e o PR são passos separados, cada um com o ok dele.
