import { test } from "node:test";
import assert from "node:assert/strict";
import { paraBrutos, soNovos, deveBuscar, marcarRecusadas, INTERVALO_BUSCA, quandoAtualizou } from "../js/banco.js";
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
/* formatos vistos na sondagem real do Meu Pluggy (Nubank e Inter, 03/12/2026) */
test("paraBrutos: fatura paga no cartão some, inclusive o PAGAMENTO TRANSPORTE do Inter", () => {
  const b = paraBrutos([T("u", "DEBIT", "CREDIT", 18.5, "Uber"), T("p", "CREDIT", "CREDIT", 300, "PAGAMENTO TRANSPORTE")]);
  assert.deepEqual(b.map(x => [x.bancoId, x.valor]), [["u", -18.5]]);
});
test("paraBrutos: fatura paga pela conta e aplicação/resgate vêm desmarcados", () => {
  const b = paraBrutos([
    T("f", "DEBIT", "BANK", 900, "Pagamento de fatura"),
    T("a", "DEBIT", "BANK", 500, "Aplicação - Cdb Porq Obj Banco"),
    T("r", "CREDIT", "BANK", 200, "Resgate - Cdb"),
    T("m", "DEBIT", "BANK", 30, "Compra no débito - Nosso Acai"),
  ]);
  assert.deepEqual(b.map(x => [x.bancoId, !!x.desmarcar]), [["f", true], ["a", true], ["r", true], ["m", false]]);
});
test("paraBrutos: Pix entre as próprias contas (mesmo valor, mesmo dia) vem desmarcado, um para um", () => {
  const b = paraBrutos([
    T("s1", "DEBIT", "BANK", 200, "Pix enviado - Rafael"),
    T("s2", "DEBIT", "BANK", 200, "Pix enviado - Maria"),
    T("e1", "CREDIT", "BANK", 200, "Transferência Recebida|RAFAEL"),
    T("e2", "CREDIT", "BANK", 200, "Pix recebido - Joao", "2026-12-02"),
    T("c1", "CREDIT", "CREDIT", 200, "Estorno"),
  ]);
  assert.deepEqual(b.map(x => [x.bancoId, !!x.desmarcar]), [["s1", true], ["s2", false], ["e1", true], ["e2", false], ["c1", false]]);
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
test("marcarRecusadas: só linha do banco desmarcada vira recusa", () => {
  const e = estadoVazio(1);
  const lote = [
    { bancoId: "a", incluir: false },
    { bancoId: "b", incluir: true },
    { incluir: false },
    { bancoId: "c", incluir: false, repetido: true },
  ];
  assert.equal(marcarRecusadas(lote, e, 9), 2);
  assert.deepEqual(e.apagados, { "banco:a": 9, "banco:c": 9 });
  assert.equal(marcarRecusadas(null, e, 9), 0);
});

test("quandoAtualizou: hoje, ontem ou a data, na hora de São Paulo", () => {
  const agora = Date.parse("2026-12-04T16:00:00Z");   /* 13h em São Paulo */
  assert.equal(quandoAtualizou("2026-12-04T09:10:00.000Z", agora), "hoje às 06:10");
  assert.equal(quandoAtualizou("2026-12-04T01:30:00.000Z", agora), "ontem às 22:30");   /* 01:30 UTC ainda é dia 3 no Brasil */
  assert.equal(quandoAtualizou("2026-12-01T12:00:00.000Z", agora), "em 01/12 às 09:00");
  assert.equal(quandoAtualizou(null, agora), "");
  assert.equal(quandoAtualizou("lixo", agora), "");
});
