/* Cartão: a fatura a pagar de cada cartão, limite, faturas por mês e parcelas. Só HTML; as contas ficam em ../cartao.js */
import { esc, din, brl, rotuloMes, abrevMes, pct, pctTxt, MESES } from "../formato.js";
import { faturas, parcelados, diaPadrao } from "../cartao.js";
import { porCategoria, faixaCategorias } from "../raiox.js";
import { nomeCurto } from "../icones.js";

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

/* colunas de cada fatura do cartão; a que está a pagar fica em destaque */
function graficoFaturas(fats){
  const maior = Math.max(...fats.map(f => f.total), 0) || 1;
  const cols = fats.map(f => `<div class="col" title="${esc(rotuloMes(f.mes) + ": " + brl(f.total))}"${f.situacao === "a pagar" ? " data-hoje" : ""}><i style="--h:${Math.max(pct(f.total, maior), 0).toFixed(1)}%"></i></div>`).join("");
  const eixo = fats.map(f => `<span>${MESES[+f.mes.slice(5) - 1].slice(0, 3)}</span>`).join("");
  return `<section class="cartao"><h2>Fatura por mês <small>em destaque, a que está a pagar</small></h2>
    <div class="colunas">${cols}</div><div class="eixo">${eixo}</div></section>`;
}

/* para onde foi a fatura a pagar, com a mesma faixa do Início; categoria vem de quem chama (regras + dicionário) */
function ondeGastei(compras, categoria){
  const gastos = compras.filter(c => c.tipo !== "CREDIT").map(c => ({ valor: c.valor, categoria: categoria(c.descricao) || "Outros" }));
  const fx = faixaCategorias(porCategoria(gastos));
  if (!fx.length) return "";
  return `<section class="cartao cc-cats"><h2>Onde gastei <small>nesta fatura</small></h2>
    <div class="faixa">${fx.map(s => `<span class="faixa-pd" style="--p:${s.pct.toFixed(2)};--c:${s.cor}"></span>`).join("")}</div>
    <div class="pilulas">${fx.map(s => `<span class="pilula"><i style="--c:${s.cor}"></i>${esc(nomeCurto(s.nome))} ${pctTxt(s.pct)}</span>`).join("")}</div></section>`;
}

export function telaCartao({ copia, venc = {}, hoje, agora, logado, msg = "", editando = null, sel = null, categoria = () => "", banco = "" }){
  const aviso = msg ? `<p class="sub cc-aviso">${esc(msg)}</p>` : "";
  if (!copia) return `<section class="convite"><h2>Ainda não busquei seu cartão</h2>${aviso}${logado
    ? `<button class="btn btn-forte" type="button" data-acao="atualizar-cartao">Buscar agora</button>`
    : `<p>Entre na sua conta para ver o cartão.</p><button class="btn btn-forte" type="button" data-acao="ir" data-aba="conta">Conta e nuvem</button>`}</section>`;

  const rodape = `<div class="cc-rodape"><small>Atualizado ${haQuanto(copia.em, agora)}${banco ? ` · banco ${esc(banco)}` : ""}</small>${logado
    ? `<button class="btn" type="button" data-acao="atualizar-cartao">Atualizar</button>`
    : `<button class="btn" type="button" data-acao="ir" data-aba="conta">Entre para atualizar</button>`}</div>`;
  if (!copia.cartoes.length) return `${aviso}<section class="convite"><h2>Nenhum cartão de crédito</h2>
    <p>O Meu Pluggy não mandou nenhum cartão.</p></section>${rodape}`;

  const cs = copia.cartoes.map((c, i) => {
    const dia = venc[c.id] || diaPadrao(c);
    const fats = faturas(c, { dia, hoje });
    return { c, nome: nomeDe(c, i), dia, fats, aPagar: fats.find(f => f.situacao === "a pagar") };
  });
  const x = cs.find(o => o.c.id === sel) || cs[0];

  const botoes = cs.length > 1 ? `<div class="chips-f cc-escolha">${cs.map(o =>
    `<button type="button" class="chip-f" data-acao="ver-cartao" data-id="${esc(o.c.id)}" aria-pressed="${o === x}">${esc(o.nome)}</button>`).join("")}</div>
    <p class="cc-total">Total dos cartões: ${din(cs.reduce((t, o) => t + o.aPagar.total, 0))}</p>` : "";

  const v = x.aPagar.vencimento && editando !== x.c.id ? rotuloVence(x.aPagar.vencimento, hoje) : null;
  let limite = "";
  if (x.c.limite){
    const livre = x.c.disponivel ?? x.c.limite;
    const usado = Math.min(100, Math.max(0, (x.c.limite - livre) / x.c.limite * 100));
    limite = `<div class="cc-limite"><div class="cc-limite-txt"><span>Limite</span><small>${din(livre)} livres de ${din(x.c.limite)}</small></div>
      <div class="cc-barra"><i style="width:${usado.toFixed(1)}%"></i></div></div>`;
  }
  const pagar = `<section class="cartao"><h2>A pagar</h2><div class="cc-pagar-lista"><div class="cc-pagar"><span class="cc-nome">${esc(x.nome)}</span>
      <span class="cc-valor">${x.aPagar.total ? din(x.aPagar.total) : "Nada nesta fatura"}</span>
      ${v ? `<button type="button" class="cc-vence" data-t="${v.grave ? "grave" : ""}" data-acao="dia-cartao" data-id="${esc(x.c.id)}">${v.txt}</button>`
          : campoDia(x.c.id, x.nome, x.dia)}</div></div>${limite}</section>`;

  const linhas = x.fats.map(f => `<details class="cc-mes"${f.situacao === "a pagar" ? " open" : ""}>
      <summary><span class="cc-mes-nome">${rotuloMes(f.mes)}</span><span class="tag" data-sit="${f.situacao.replace(" ", "-")}">${f.situacao}</span>
        <span class="cc-mes-totais">${din(f.total)}${f.oficial ? ` <em class="cc-oficial">valor do banco</em>` : ""}</span></summary>
      <div class="cc-compras">${f.compras.length ? f.compras.map(linhaCompra).join("") : `<p class="sub">Nada nesta fatura</p>`}</div>
    </details>`).join("");

  const parc = parcelados(x.c, { dia: x.dia, hoje });
  const parcelado = parc.length ? `<section class="cartao"><h2>Parcelado <small>falta ${din(parc.reduce((t, p) => t + p.falta, 0))}</small></h2>
    ${parc.map(p => `<div class="cc-parc"><span class="cc-desc">${esc(p.descricao)}
      <small>parcela ${p.n} de ${p.de} · termina em ${abrevMes(p.termina)}</small></span>
      <span class="cc-v">${din(p.valor)}<small>faltam ${p.restantes} × ${din(p.valor)} = ${din(p.falta)}</small></span></div>`).join("")}
  </section>` : "";

  return `${aviso}${botoes}
    ${pagar}
    ${graficoFaturas(x.fats)}
    ${ondeGastei(x.aPagar.compras, categoria)}
    <section class="cartao"><h2>Faturas</h2>${linhas}</section>
    ${parcelado}
    ${rodape}`;
}
