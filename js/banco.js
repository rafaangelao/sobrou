/* Extrato do banco (Meu Pluggy): converte, filtra o que é novo e decide quando buscar. Funções puras. */
import { normalizar } from "./base.js";
import { ehPagamentoDaFatura } from "./cartao.js";

export const INTERVALO_BUSCA = 6 * 60 * 60 * 1000;   /* o Meu Pluggy só atualiza uma vez por dia */

/* saída negativa, entrada positiva, pelo `tipo` (DEBIT/CREDIT): o sinal de `amount` muda entre conta e cartão.
   `desmarcar` = vem desmarcado na conferência, porque não é gasto nem renda. */
export function paraBrutos(transacoes){
  const out = [], conta = [];
  for (const t of transacoes || []){
    const valor = Math.abs(Number(t.valor));
    if (!t.id || !t.data || !Number.isFinite(valor) || valor === 0) continue;
    const descricao = String(t.descricao || "").trim() || "Sem descrição";
    const norma = normalizar(descricao);
    /* no cartão, a fatura paga não é entrada: o gasto já veio compra por compra */
    if (t.conta === "CREDIT" && ehPagamentoDaFatura({ tipo: t.tipo, descricao })) continue;
    const b = { data: t.data, descricao, valor: t.tipo === "CREDIT" ? valor : -valor, bancoId: String(t.id) };
    if (t.conta === "BANK"){
      /* fatura paga pela conta (as compras vêm do cartão) e dinheiro indo ou voltando de aplicação */
      if (norma.includes("fatura") || /\b(aplicacao|resgate)\b/.test(norma)) b.desmarcar = true;
      else conta.push(b);
    }
    out.push(b);
  }
  /* Pix entre as próprias contas: saída numa e entrada noutra, mesmo valor no mesmo dia, um para um */
  const entradas = conta.filter(b => b.valor > 0);
  for (const s of conta.filter(b => b.valor < 0)){
    const i = entradas.findIndex(e => e.data === s.data && e.valor === -s.valor);
    if (i >= 0){ s.desmarcar = entradas[i].desmarcar = true; entradas.splice(i, 1); }
  }
  return out;
}

export function soNovos(brutos, estado){
  const usados = new Set(estado.lancamentos.map(l => l.bancoId).filter(Boolean));
  return brutos.filter(b => !usados.has(b.bancoId) && !estado.apagados["banco:" + b.bancoId]);
}

/* linha do banco desmarcada na conferência (inclusive a repetida) não volta na próxima busca */
export function marcarRecusadas(lote, estado, agora){
  let n = 0;
  for (const r of lote || []) if (r.bancoId && !r.incluir){ estado.apagados["banco:" + r.bancoId] = agora; n++; }
  return n;
}

export const deveBuscar =(ultimaEm, agora) => !ultimaEm || agora - ultimaEm >= INTERVALO_BUSCA;

/* "hoje às 06:10", "ontem às 22:30" ou "em 01/12 às 09:00", no horário de São Paulo */
export function quandoAtualizou(iso, agora){
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return "";
  const sp = { timeZone: "America/Sao_Paulo" };
  const dia = ms => new Date(ms).toLocaleDateString("sv-SE", sp);
  const hora = new Date(t).toLocaleTimeString("pt-BR", { ...sp, hour: "2-digit", minute: "2-digit" });
  const d = dia(t);
  if (d === dia(agora)) return "hoje às " + hora;
  if (d === dia(agora - 864e5)) return "ontem às " + hora;
  return `em ${d.slice(8)}/${d.slice(5, 7)} às ${hora}`;
}
