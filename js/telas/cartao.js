/* Cartão: a fatura a pagar de cada cartão, limite, faturas por mês e parcelas. Só HTML; as contas ficam em ../cartao.js */
import { esc, din, rotuloMes, abrevMes } from "../formato.js";
import { faturas, parcelados, diaPadrao } from "../cartao.js";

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

export function telaCartao({ copia, venc = {}, hoje, agora, logado, msg = "", editando = null }){
  const aviso = msg ? `<p class="sub cc-aviso">${esc(msg)}</p>` : "";
  if (!copia) return `<section class="convite"><h2>Ainda não busquei seu cartão</h2>${aviso}${logado
    ? `<button class="btn btn-forte" type="button" data-acao="atualizar-cartao">Buscar agora</button>`
    : `<p>Entre na sua conta para ver o cartão.</p><button class="btn btn-forte" type="button" data-acao="ir" data-aba="conta">Conta e nuvem</button>`}</section>`;

  const rodape = `<div class="cc-rodape"><small>Atualizado ${haQuanto(copia.em, agora)}</small>${logado
    ? `<button class="btn" type="button" data-acao="atualizar-cartao">Atualizar</button>`
    : `<button class="btn" type="button" data-acao="ir" data-aba="conta">Entre para atualizar</button>`}</div>`;
  if (!copia.cartoes.length) return `${aviso}<section class="convite"><h2>Nenhum cartão de crédito</h2>
    <p>O Meu Pluggy não mandou nenhum cartão.</p></section>${rodape}`;

  const cs = copia.cartoes.map((c, i) => {
    const dia = venc[c.id] || diaPadrao(c);
    const fats = faturas(c, { dia, hoje });
    return { c, nome: nomeDe(c, i), dia, fats, aPagar: fats.find(f => f.situacao === "a pagar"), parc: parcelados(c, { dia, hoje }) };
  });

  const blocos = cs.map(x => {
    const v = x.aPagar.vencimento && editando !== x.c.id ? rotuloVence(x.aPagar.vencimento, hoje) : null;
    return `<div class="cc-pagar"><span class="cc-nome">${esc(x.nome)}</span>
      <span class="cc-valor">${x.aPagar.total ? din(x.aPagar.total) : "Nada nesta fatura"}</span>
      ${v ? `<button type="button" class="cc-vence" data-t="${v.grave ? "grave" : ""}" data-acao="dia-cartao" data-id="${esc(x.c.id)}">${v.txt}</button>`
          : campoDia(x.c.id, x.nome, x.dia)}</div>`;
  }).join("");
  const total = cs.length > 1 ? `<p class="cc-total">Total a pagar: ${din(cs.reduce((t, x) => t + x.aPagar.total, 0))}</p>` : "";

  const limites = cs.filter(x => x.c.limite).map(x => {
    const livre = x.c.disponivel ?? x.c.limite;
    const usado = Math.min(100, Math.max(0, (x.c.limite - livre) / x.c.limite * 100));
    return `<div class="cc-limite"><div class="cc-limite-txt"><span>${esc(x.nome)}</span><small>${din(livre)} livres de ${din(x.c.limite)}</small></div>
      <div class="cc-barra"><i style="width:${usado.toFixed(1)}%"></i></div></div>`;
  });

  const meses = [...new Set(cs.flatMap(x => x.fats.map(f => f.mes)))].sort();
  const linhas = meses.map(m => {
    const doMes = cs.map(x => ({ x, f: x.fats.find(f => f.mes === m) })).filter(o => o.f);
    const sit = doMes.some(o => o.f.situacao === "a pagar") ? "a pagar" : doMes[0].f.situacao;
    return `<details class="cc-mes"${sit === "a pagar" ? " open" : ""}>
      <summary><span class="cc-mes-nome">${rotuloMes(m)}</span><span class="tag" data-sit="${sit.replace(" ", "-")}">${sit}</span>
        <span class="cc-mes-totais">${doMes.map(o => `${esc(o.x.nome)} ${din(o.f.total)}${o.f.oficial ? ` <em class="cc-oficial">valor do banco</em>` : ""}`).join(" · ")}</span></summary>
      ${doMes.map(o => `<div class="cc-compras"><h3>${esc(o.x.nome)}</h3>${o.f.compras.length
        ? o.f.compras.map(linhaCompra).join("") : `<p class="sub">Nada nesta fatura</p>`}</div>`).join("")}
    </details>`;
  }).join("");

  const parc = cs.flatMap(x => x.parc.map(p => ({ ...p, nome: x.nome })));
  const parcelado = parc.length ? `<section class="cartao"><h2>Parcelado <small>falta ${din(parc.reduce((t, p) => t + p.falta, 0))}</small></h2>
    ${parc.map(p => `<div class="cc-parc"><span class="cc-desc">${esc(p.descricao)}
      <small>${esc(p.nome)} · parcela ${p.n} de ${p.de} · termina em ${abrevMes(p.termina)}</small></span>
      <span class="cc-v">${din(p.valor)}<small>faltam ${p.restantes} × ${din(p.valor)} = ${din(p.falta)}</small></span></div>`).join("")}
  </section>` : "";

  return `${aviso}
    <section class="cartao"><h2>A pagar</h2><div class="cc-pagar-lista">${blocos}</div>${total}</section>
    ${limites.length ? `<section class="cartao"><h2>Limite</h2>${limites.join("")}</section>` : ""}
    <section class="cartao"><h2>Faturas</h2>${linhas}</section>
    ${parcelado}
    ${rodape}`;
}
