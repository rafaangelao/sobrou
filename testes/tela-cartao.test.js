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
test("um cartão por vez: botões no topo, o primeiro abre, total dos dois numa linha", () => {
  const h = telaCartao({ ...base, copia: copia([nubank, inter]), venc: { k1: 6 } });
  assert.match(h, /data-acao="ver-cartao" data-id="k1" aria-pressed="true"/);
  assert.match(h, /data-acao="ver-cartao" data-id="k2" aria-pressed="false"/);
  assert.match(h, /Cartão 2/);                  /* nome vazio vira Cartão 2 no botão */
  assert.match(h, /vence 06\/12, em 3 dias/);   /* Nubank: dia que o Rafael informou */
  assert.doesNotMatch(h, /vence 10\/12/);       /* o Inter não aparece com o Nubank aberto */
  assert.ok(h.includes(brl(150)), "Nubank: 100 + parcela de 50");
  assert.ok(h.includes(brl(170)), "total dos dois cartões");
  assert.doesNotMatch(h, /Loja i/);
});
test("escolher o outro cartão mostra só as compras e o vencimento dele", () => {
  const h = telaCartao({ ...base, copia: copia([nubank, inter]), venc: { k1: 6 }, sel: "k2" });
  assert.match(h, /data-id="k2" aria-pressed="true"/);
  assert.match(h, /vence 10\/12, em 7 dias/);   /* Inter: dia da última fatura fechada */
  assert.match(h, /Loja i/);
  assert.doesNotMatch(h, /Loja a/);
  assert.doesNotMatch(h, /CURSO/);
});
test("cartão escolhido que sumiu volta para o primeiro; um cartão só não tem botões", () => {
  assert.match(telaCartao({ ...base, copia: copia([nubank, inter]), venc: { k1: 6 }, sel: "velho" }), /data-id="k1" aria-pressed="true"/);
  const um = telaCartao({ ...base, copia: copia([nubank]), venc: { k1: 6 } });
  assert.doesNotMatch(um, /ver-cartao/);
  assert.doesNotMatch(um, /Total dos cartões/);
});
test("gráfico da fatura por mês, com a fatura a pagar em destaque", () => {
  const h = telaCartao({ ...base, copia: copia([nubank]), venc: { k1: 6 } });
  assert.match(h, /Fatura por mês/);
  assert.equal(h.match(/class="col"/g).length, 2);          /* dez/26 a pagar e jan/27 com a parcela prevista */
  assert.equal(h.match(/class="col"[^>]*data-hoje/g).length, 1);
});
test("onde gastei: categorias da fatura a pagar; o que não reconhece vai para Outros", () => {
  const categoria = d => (d === "Loja a" ? "Comida/Fast Food" : "");
  const h = telaCartao({ ...base, copia: copia([nubank]), venc: { k1: 6 }, categoria });
  assert.match(h, /Onde gastei/);
  assert.match(h, /Comida 67%/);
  assert.match(h, /Outros 33%/);
});
test("sem dia de vencimento pede o dia; tocar na data abre o campo com o dia atual", () => {
  assert.match(telaCartao({ ...base, copia: copia([nubank]), venc: {} }), /Em que dia vence\?[\s\S]*data-venc="k1"/);
  assert.match(telaCartao({ ...base, copia: copia([nubank]), venc: { k1: 6 }, editando: "k1" }), /data-venc="k1" value="6"/);
});
test("limite só de quem tem; faturas com etiqueta e valor do banco; parcelado; rodapé", () => {
  const h = telaCartao({ ...base, copia: copia([nubank, inter]), venc: { k1: 6 } });
  assert.match(h, /livres de/);
  assert.equal(h.match(/class="cc-limite"/g).length, 1);
  for (const s of ["a-pagar", "futura"]) assert.match(h, new RegExp(`data-sit="${s}"`));
  assert.match(h, /parcela 2 de 3/);
  assert.match(h, /cc-prevista/);
  assert.match(h, /Atualizado há 2 h/);
  assert.match(h, /data-acao="atualizar-cartao"/);
  const i = telaCartao({ ...base, copia: copia([nubank, inter]), venc: { k1: 6 }, sel: "k2" });
  assert.doesNotMatch(i, /class="cc-limite"/);
  assert.match(i, /data-sit="passada"/);
  assert.match(i, /valor do banco/);
  assert.doesNotMatch(i, /Parcelado/);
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
test("rodapé diz quando o Meu Pluggy atualizou o banco", () => {
  assert.match(telaCartao({ ...base, copia: copia([nubank]), venc: { k1: 6 }, banco: "hoje às 06:10" }), /Atualizado há 2 h · banco hoje às 06:10/);
});
