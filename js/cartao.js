/* Cartão de crédito: faturas, vencimento e parcelas a partir do que o Meu Pluggy manda. Funções puras. */
import { normalizar, mesDe, diasNoMes, somarMeses } from "./base.js";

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
