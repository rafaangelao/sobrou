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
