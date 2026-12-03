/* Mostra o FORMATO dos dados do Meu Pluggy (tipos, sinais, parcelas, status), não os valores.
   Uso no PowerShell, com as chaves só no terminal (Read-Host não grava o que você digita no histórico):
     $env:PLUGGY_CLIENT_ID = Read-Host "Client ID"
     $env:PLUGGY_CLIENT_SECRET = Read-Host "Client Secret"
     $env:PLUGGY_ITEM_IDS = Read-Host "Código do item"
     node ferramentas/sondar-pluggy.mjs */
const P = "https://api.pluggy.ai";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/* colar no terminal às vezes traz espaço ou aspas junto */
const limpo = nome => (process.env[nome] || "").trim().replace(/^["']+|["']+$/g, "").trim();
/* diz o tamanho e se tem cara de código do Pluggy, nunca o valor */
const forma = (nome, v) => `${nome}: ${v.length} caracteres, ${UUID.test(v) ? "formato ok" : "formato diferente do esperado (36 caracteres, xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)"}`;

async function main(){
  const clientId = limpo("PLUGGY_CLIENT_ID"), clientSecret = limpo("PLUGGY_CLIENT_SECRET"), itens = limpo("PLUGGY_ITEM_IDS");
  if (!clientId || !clientSecret || !itens) throw new Error("Faltam PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET e PLUGGY_ITEM_IDS no terminal.");

  const ra = await fetch(P + "/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId, clientSecret }) });
  if (!ra.ok){
    const corpo = await ra.json().catch(() => ({}));
    throw new Error(`Pluggy recusou as chaves (${ra.status}${corpo.message ? ": " + corpo.message : ""}).\n  ${forma("Client ID", clientId)}\n  ${forma("Client Secret", clientSecret)}`);
  }
  const { apiKey } = await ra.json();
  const pegar = async c => { const r = await fetch(P + c, { headers: { "X-API-KEY": apiKey } }); if (!r.ok) throw new Error(c.split("?")[0].replace(/\/[^/]{20,}$/, "/…") + " " + r.status); return r.json(); };
  const desde = new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10);

  for (const id of itens.split(",").map(s => s.trim()).filter(Boolean)){
    if (!UUID.test(id)) console.log(`\nAviso: ${forma("Código do item", id)}`);
    const item = await pegar("/items/" + encodeURIComponent(id));
    console.log(`\nItem: conector=${item.connector?.name} status=${item.status} execucao=${item.executionStatus} consentimento-ate=${item.consentExpiresAt}`);
    for (const c of (await pegar("/accounts?itemId=" + encodeURIComponent(id))).results || []){
      /* /transactions antigo dá 410 para aplicação nova: v2 com cursor, `next` vem pronto para colar */
      const results = []; let q = `?accountId=${c.id}&dateFrom=${desde}`, paginas = 0;
      for (; q && paginas < 20; paginas++){ const p = await pegar("/v2/transactions" + q); results.push(...(p.results || [])); q = p.next ? "?" + p.next.split("?").pop() : null; }
      console.log(`  Conta tipo=${c.type} subtipo=${c.subtype} transações=${results.length} páginas=${paginas}`);
      const grupos = {};
      for (const t of results) (grupos[`${t.type} sinal=${Math.sign(t.amount)}`] ||= []).push(t);
      for (const [k, ts] of Object.entries(grupos))
        console.log(`    ${k}: ${ts.length} · ex.: ${ts.slice(0, 3).map(t => JSON.stringify((t.description || "").slice(0, 30))).join(", ")} · data ex.: ${ts[0].date}`);
      const pag = results.filter(t => /pag|fatura/i.test(t.description || "")).slice(0, 3);
      if (pag.length) console.log(`    Parecem pagamento/fatura: ${pag.map(t => `${t.type} ${JSON.stringify((t.description || "").slice(0, 30))}`).join(", ")}`);
      const parc = results.find(t => t.creditCardMetadata?.totalInstallments > 1);
      if (parc) console.log(`    Parcela: ${JSON.stringify({ n: parc.creditCardMetadata.installmentNumber, de: parc.creditCardMetadata.totalInstallments, data: parc.date, descr: parc.description })}`);
    }
  }
}

/* exitCode em vez de process.exit: sair à força com conexão aberta derruba o Node no Windows */
main().catch(e => { console.error(e.message); process.exitCode = 1; });
