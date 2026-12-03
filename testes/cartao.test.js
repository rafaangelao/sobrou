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
