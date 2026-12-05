/* Busca o extrato no Meu Pluggy só para o dono do Sobrou. As chaves ficam nas variáveis do Vercel, nunca no repo. */
import { SUPABASE_URL, SUPABASE_CHAVE } from "../js/config.js";

const PLUGGY = "https://api.pluggy.ai";
const DIA = 864e5, PADRAO_DIAS = 40, MAX_DIAS = 90, MAX_PAGINAS = 50;   /* 50 × 500 lançamentos por conta: folga para 90 dias */
const VENCIDO = ["LOGIN_ERROR", "OUTDATED", "WAITING_USER_INPUT"];

const json = (status, corpo) => new Response(JSON.stringify(corpo), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

/* dia do Brasil: 22h em São Paulo já é o dia seguinte em UTC.
   Só o dia (sem hora, ou meia-noite UTC exata, de banco que não sabe a hora) fica como veio. */
export const dataBR = iso => /^\d{4}-\d{2}-\d{2}(T00:00:00(\.0+)?Z)?$/.test(iso) ? iso.slice(0, 10)
  : new Date(iso).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

const diaAtras = (agora, n) => dataBR(new Date(agora - n * DIA).toISOString());

function janela(desde, agora){
  const pedido = /^\d{4}-\d{2}-\d{2}$/.test(desde || "") ? desde : diaAtras(agora, PADRAO_DIAS);
  return { from: pedido < diaAtras(agora, MAX_DIAS) ? diaAtras(agora, MAX_DIAS) : pedido, to: diaAtras(agora, 0) };
}

export async function responder(request, env, f = fetch, agora = Date.now()){
  const { PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET, PLUGGY_ITEM_IDS, SOBROU_DONO_ID } = env;
  if (!PLUGGY_CLIENT_ID || !PLUGGY_CLIENT_SECRET || !PLUGGY_ITEM_IDS || !SOBROU_DONO_ID)
    return json(503, { erro: "nao-configurado" });
  const auth = request.headers.get("authorization") || "";
  if (!/^Bearer \S+$/.test(auth)) return json(401, { erro: "nao-autorizado" });

  try {
    const quem = await f(SUPABASE_URL + "/auth/v1/user", { headers: { apikey: SUPABASE_CHAVE, Authorization: auth } });
    const user = quem.ok ? await quem.json() : null;
    if (!user || user.id !== SOBROU_DONO_ID) return json(401, { erro: "nao-autorizado" });

    const corpo = await request.json().catch(() => ({}));
    const { from, to } = janela(corpo?.desde, agora);
    const longe = diaAtras(agora, MAX_DIAS);   /* o cartão vem com 90 dias para fechar as faturas inteiras */

    const ra = await f(PLUGGY + "/auth", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId: PLUGGY_CLIENT_ID, clientSecret: PLUGGY_CLIENT_SECRET }) });
    if (!ra.ok) throw new Error("auth " + ra.status);
    const { apiKey } = await ra.json();
    const pegar = async caminho => {
      const r = await f(PLUGGY + caminho, { headers: { "X-API-KEY": apiKey } });
      if (!r.ok) throw new Error(caminho.split("?")[0].replace(/\/[^/]{20,}/g, "") + " " + r.status);   /* só o recurso e o status: sem ids no log */
      return r.json();
    };
    /* faturas fechadas (só alguns bancos mandam); sem elas o app soma as compras */
    const fechadasDe = async id => {
      try {
        return ((await pegar("/bills?accountId=" + encodeURIComponent(id))).results || []).map(b => ({
          mes: dataBR(b.dueDate).slice(0, 7), vencimento: dataBR(b.dueDate),
          fechamento: b.billClosingDate ? dataBR(b.billClosingDate) : null,
          total: Number(b.totalAmount) || 0, minimo: b.minimumPaymentAmount ?? null }));
      } catch (e){ console.error("banco: faturas", e.message); return []; }
    };

    const transacoes = [], avisos = [], cartoes = [], datas = [], saldos = [];
    for (const itemId of PLUGGY_ITEM_IDS.split(",").map(s => s.trim()).filter(Boolean)){
      const item = await pegar("/items/" + encodeURIComponent(itemId));
      if (VENCIDO.includes(item.status)){
        avisos.push({ banco: item.connector?.name || "banco", problema: "autorizacao-vencida" });
        continue;
      }
      if (item.lastUpdatedAt) datas.push(item.lastUpdatedAt);   /* quando o Meu Pluggy copiou do banco pela última vez */
      const contas = (await pegar("/accounts?itemId=" + encodeURIComponent(itemId))).results || [];
      for (const c of contas.filter(c => c.type === "BANK" || c.type === "CREDIT")){
        const credito = c.type === "CREDIT", compras = [];
        if (!credito && c.balance != null && Number.isFinite(Number(c.balance))) saldos.push(Number(c.balance));
        /* o /transactions antigo dá 410 para aplicação nova: o v2 pagina por cursor, e `next` já vem pronto para colar */
        let q = `?accountId=${encodeURIComponent(c.id)}&dateFrom=${credito ? longe : from}&dateTo=${to}`;
        for (let n = 0; q && n < MAX_PAGINAS; n++){
          const p = await pegar("/v2/transactions" + q);
          for (const t of p.results || []){
            const b = { id: t.id, data: dataBR(t.date), descricao: t.description || t.descriptionRaw || "",
                        valor: Math.abs(Number(t.amount) || 0), tipo: t.type };
            if (b.data >= from) transacoes.push({ ...b, conta: c.type });   /* a conferência continua só com a janela pedida */
            if (credito){
              const m = t.creditCardMetadata || {};
              compras.push({ ...b, fatura: /^\d{4}-\d{2}$/.test(m.billForecastDate || "") ? m.billForecastDate : null,
                             parcela: m.totalInstallments > 1 ? { n: Number(m.installmentNumber), de: Number(m.totalInstallments) } : null });
            }
          }
          q = p.next ? "?" + p.next.split("?").pop() : null;
        }
        if (credito) cartoes.push({ id: c.id, nome: c.name || "", limite: c.creditData?.creditLimit ?? null,
          disponivel: c.creditData?.availableCreditLimit ?? null, janelaDe: longe, fechadas: await fechadasDe(c.id), compras });
      }
    }
    /* o mais antigo: é o que explica um lançamento que ainda não chegou */
    return json(200, { transacoes, avisos, cartoes, bancoEm: datas.sort()[0] || null,
      saldo: saldos.length ? Math.round(saldos.reduce((t, v) => t + v, 0) * 100) / 100 : null });
  } catch (e){
    console.error("banco: falhou", e.message);
    return json(502, { erro: "pluggy", mensagem: "Não consegui falar com o banco agora." });
  }
}

export const POST = request => responder(request, process.env);
