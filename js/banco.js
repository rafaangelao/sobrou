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

/* linha do banco desmarcada na conferência (inclusive a repetida) não volta na próxima busca */
export function marcarRecusadas(lote, estado, agora){
  let n = 0;
  for (const r of lote || []) if (r.bancoId && !r.incluir){ estado.apagados["banco:" + r.bancoId] = agora; n++; }
  return n;
}

export const deveBuscar =(ultimaEm, agora) => !ultimaEm || agora - ultimaEm >= INTERVALO_BUSCA;
