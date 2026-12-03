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

/* a mesma compra em meses diferentes: loja sem o "n/m", total de parcelas, mês em que começou e valor em reais inteiros
   (o mês de início separa a mesma compra feita de novo; o valor separa duas compras na mesma loja no mesmo mês) */
const inicio = c => somarMeses(mesDaCompra(c), 1 - c.parcela.n);
const chaveCompra = c => [normalizar(tirarParcela(c.descricao)), c.parcela.de, inicio(c), Math.round(c.valor)].join("|");

function porCompra(compras){
  const grupos = new Map();
  for (const c of compras){
    if (!c.parcela || c.tipo !== "DEBIT") continue;
    const k = chaveCompra(c);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(c);
  }
  return [...grupos.values()];
}

export function projetarParcelas(compras){
  const novas = [];
  for (const itens of porCompra(compras)){
    const ultima = Math.max(...itens.map(c => c.parcela.n));
    /* uma projeção por item da última parcela: duas compras iguais no mesmo mês são duas compras */
    for (const c of itens.filter(c => c.parcela.n === ultima))
      for (let n = ultima + 1; n <= c.parcela.de; n++)
        novas.push({ ...c, id: c.id + ":" + n, parcela: { n, de: c.parcela.de },
                     fatura: somarMeses(mesDaCompra(c), n - c.parcela.n), projetada: true });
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
  const out = [];
  for (const itens of porCompra(projetarParcelas(cartao.compras || []))){
    const abertas = itens.filter(c => mesDaCompra(c) >= aPagar).sort((x, y) => x.parcela.n - y.parcela.n);
    if (!abertas.length) continue;
    const atual = abertas[0], meses = [...new Set(abertas.map(mesDaCompra))].sort();
    out.push({ descricao: tirarParcela(atual.descricao) || atual.descricao, valor: somar(abertas.filter(c => mesDaCompra(c) === mesDaCompra(atual))),
               n: atual.parcela.n, de: atual.parcela.de, restantes: meses.length, falta: somar(abertas), termina: meses[meses.length - 1] });
  }
  return out.sort((x, y) => (x.termina < y.termina ? -1 : 1));
}

/* autorização vencida: o banco não manda aquele cartão, e fica a cópia antiga dele
   na mesma ordem, para o "Cartão 2" não trocar de nome; sem aviso, vale só o que veio */
export function juntarCopia(antiga, cartoes, em, comAviso){
  const velhos = comAviso ? lerCopia(antiga)?.cartoes || [] : [];
  const porId = new Map(cartoes.map(c => [c.id, c]));
  return { versao: VERSAO_COPIA, em, cartoes: [...velhos.map(c => porId.get(c.id) || c),
                                                ...cartoes.filter(c => !velhos.some(v => v.id === c.id))] };
}
