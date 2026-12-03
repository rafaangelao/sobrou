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

import { tirarParcela, projetarParcelas, mesAPagar, faturas, parcelados, juntarCopia } from "../js/cartao.js";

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
test("mesma compra feita de novo em outro mês: as duas projetam e o Parcelado mostra as duas (revisão final)", () => {
  const L = (id, f, n) => C(id, 100, f, { descricao: `LOJA ${n}/3`, parcela: { n, de: 3 } });
  const k = cartao([L("a1", "2026-10", 1), L("a2", "2026-11", 2), L("a3", "2026-12", 3), L("b1", "2026-12", 1)]);
  const t = Object.fromEntries(faturas(k, { dia: 6, hoje: HOJE }).map(x => [x.mes, x.total]));
  assert.deepEqual([t["2026-12"], t["2027-01"], t["2027-02"]], [200, 100, 100]);
  assert.deepEqual(parcelados(k, { dia: 6, hoje: HOJE }).map(p => [p.n, p.restantes, p.falta, p.termina]),
    [[3, 1, 100, "2026-12"], [1, 3, 300, "2027-02"]]);
});
test("duas compras iguais no mesmo mês: as parcelas futuras das duas entram (revisão final)", () => {
  const k = cartao([C("a", 100, "2026-12", { descricao: "LOJA 1/3", parcela: { n: 1, de: 3 } }),
                    C("b", 100, "2026-12", { descricao: "LOJA 1/3", parcela: { n: 1, de: 3 } })]);
  const t = Object.fromEntries(faturas(k, { dia: 6, hoje: HOJE }).map(x => [x.mes, x.total]));
  assert.deepEqual([t["2026-12"], t["2027-01"], t["2027-02"]], [200, 200, 200]);
  assert.deepEqual(parcelados(k, { dia: 6, hoje: HOJE }).map(p => [p.valor, p.restantes, p.falta]), [[200, 3, 600]]);
});
test("juntarCopia: autorização vencida mantém o cartão antigo, na mesma ordem; sem aviso, vale só o que veio", () => {
  const antiga = { versao: 1, em: 1, cartoes: [{ id: "nu", nome: "Nubank" }, { id: "in", nome: "Inter", limite: 1 }] };
  const veio = [{ id: "in", nome: "Inter", limite: 2 }];
  assert.deepEqual(juntarCopia(antiga, veio, 9, true),
    { versao: 1, em: 9, cartoes: [{ id: "nu", nome: "Nubank" }, { id: "in", nome: "Inter", limite: 2 }] });
  assert.deepEqual(juntarCopia(antiga, veio, 9, false), { versao: 1, em: 9, cartoes: veio });
  assert.deepEqual(juntarCopia(null, [], 9, true), { versao: 1, em: 9, cartoes: [] });
  assert.deepEqual(juntarCopia(antiga, [...veio, { id: "novo" }], 9, true).cartoes.map(c => c.id), ["nu", "in", "novo"]);
});
