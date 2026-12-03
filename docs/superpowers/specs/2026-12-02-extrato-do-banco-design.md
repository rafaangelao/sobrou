# Extrato do banco direto no Sobrou (Open Finance via Meu Pluggy)

Data: 2026-12-02 · Branch: `feat/extrato-do-banco`

## 1. Objetivo

O Sobrou passa a **buscar sozinho o extrato da conta e as compras do cartão** do Rafael, sem baixar arquivo. Tudo o que chega passa pela mesma conferência do CSV/OFX: nada entra sem ele ver.

**O que o Rafael disse**
- Viu num vídeo um app parecido que puxava o extrato do banco por API e quer o mesmo.
- **Só ele usa** o Sobrou. A conexão vale para as contas dele.
- Puxar **conta corrente e cartão de crédito**.
- Quer **automático**: o app busca sozinho ao abrir, e ele **confirma** antes de gravar.
- A chave secreta fica numa **função no Vercel**, no próprio repo.
- Aprovou as partes 1 (servidor), 2 (app) e 3 (erros, segurança e testes).

**Suposições (podem ser corrigidas na revisão)**
- O acesso ao banco é pelo **Meu Pluggy**, gratuito para uso pessoal: até 5 conexões, só contas do CPF dele. Os dados nos bancos atualizam uma vez por dia e a autorização vale até 12 meses.
- Nenhuma mudança no banco de dados do Supabase. Nenhuma dependência nova.
- A busca automática olha os **últimos 40 dias**. É o bastante para cobrir quem passa semanas sem abrir o app.

**Pronto quando**
- Ao abrir o app logado e com internet, se houver lançamento novo no banco, aparece no Início o aviso "N novos do banco · Conferir". O toque abre a conferência de sempre.
- Na tela Importar, "Buscar do banco agora" faz o mesmo na hora.
- O que ele importou, desmarcou ou apagou não volta nas próximas buscas.
- Sem login, ou logado com outro usuário, a função não entrega nenhum dado.
- O extrato nunca fica guardado no cache do modo offline.
- Todos os testes antigos e os novos passam.

## 2. Como os dados andam

```
App (logado)  --POST /api/banco + crachá da sessão-->  Função no Vercel
                                                       1. pergunta ao Supabase de quem é o crachá
                                                       2. é o dono? senão 401, sem dados
                                                       3. POST api.pluggy.ai/auth -> chave temporária
                                                       4. GET /accounts e /transactions de cada conexão
App  <--{ transacoes: [id, data, descricao, valor, tipo, conta] }--
 -> js/banco.js: converte para linhas e tira o que já foi usado ou recusado
 -> montarLote() de sempre: repetidos, fixas, categoria pelas regras
 -> aviso no Início -> "Confira antes de importar"
```

## 3. A função no servidor: `api/banco.js`

Função do Vercel em Node, ES module. O `package.json` já tem `"type": "module"`.

**Variáveis secretas no Vercel** (nunca no código, o repo é público):

| Nome | O que é |
|---|---|
| `PLUGGY_CLIENT_ID` | Client ID da aplicação no painel do Pluggy |
| `PLUGGY_CLIENT_SECRET` | Client Secret da mesma aplicação |
| `PLUGGY_ITEM_IDS` | código de cada conexão (item) do Meu Pluggy, separados por vírgula |
| `SOBROU_DONO_ID` | o id do usuário do Rafael no Supabase (Auth) |

A URL e a chave publicável do Supabase vêm de `js/config.js`, que já é público.

**Entrada:** `POST /api/banco` com o cabeçalho `Authorization: Bearer <access_token da sessão do Supabase>` e o corpo opcional `{ "desde": "AAAA-MM-DD" }`. Sem `desde`, usa hoje menos 40 dias. Nunca busca mais de 90 dias para trás.

**Passos**
1. Qualquer método que não seja POST: `405`.
2. Faltando alguma variável: `503 { erro: "nao-configurado" }`.
3. Login: `GET {SUPABASE_URL}/auth/v1/user` com `apikey` (chave publicável) e o mesmo `Authorization`. Se não vier 200, ou se o `id` for diferente de `SOBROU_DONO_ID`: `401 { erro: "nao-autorizado" }`. Nada do Pluggy é chamado antes disso.
4. `POST https://api.pluggy.ai/auth` com `{ clientId, clientSecret }` devolve a `apiKey`. As chamadas seguintes usam o cabeçalho `X-API-KEY`.
5. Para cada item:
   - `GET /items/{id}`: se o status indicar autorização vencida ou erro de login, entra um aviso em `avisos`, por exemplo `{ banco: "Nubank", problema: "autorizacao-vencida" }`, e o item é pulado.
   - `GET /accounts?itemId={id}`: contas do tipo `BANK` e `CREDIT`.
   - `GET /v2/transactions?accountId=…&dateFrom=…&dateTo=…`, seguindo o cursor `next` até vir nulo (o `/transactions` antigo responde 410 para aplicação criada depois de 02/06/2026).
6. Resposta `200` com o cabeçalho `Cache-Control: no-store`:
   ```json
   { "transacoes": [ { "id": "…", "data": "2026-12-01", "descricao": "…", "valor": 42.9, "tipo": "DEBIT", "conta": "CREDIT" } ],
     "avisos": [] }
   ```
   Só esses campos. Nada de saldo, número de conta, CPF, nome do titular ou categoria do Pluggy.
7. Falha no Pluggy: `502 { erro: "pluggy", mensagem: "<texto curto>" }`.

**Regras de segurança**
- Nunca escrever corpo de resposta, token ou transação no log (`console.log`). Só o código do erro.
- Compara o id do usuário, não o e-mail.

**Primeiro passo da implementação: chamada de sondagem.** Com a conta do Rafael criada, fazer uma chamada real e anotar três coisas antes de escrever a conversão: (a) como vem o sinal de `amount` e o `type` numa compra do cartão e num Pix de saída; (b) como vêm as compras parceladas no cartão; (c) os valores de status de um item com autorização vencida. O que for anotado vira caso de teste em `testes/banco.test.js`.

## 4. No app

### 4.1 Módulo novo `js/banco.js` (puro e testado)
- `paraBrutos(transacoes)` devolve `[{ data, descricao, valor, bancoId }]`, com `valor` **negativo para saída e positivo para entrada**, na conta e no cartão. A regra exata do sinal sai da sondagem (§3).
- `soNovos(brutos, estado)` tira as linhas cujo `bancoId` já está em algum lançamento ou aparece em `estado.apagados["banco:" + bancoId]`.
- `deveBuscar(ultimaEm, agora)` devolve verdadeiro se passaram 6 horas ou mais desde a última busca, ou se nunca buscou.

### 4.2 Chamada (`js/nuvem.js`)
- `buscarBanco(desde)` pega o `access_token` da sessão atual e faz o `POST /api/banco`. Devolve o JSON, ou `{ erro }` em falha de rede.

### 4.3 Busca automática (`js/painel.js`)
- Roda em `entrou(usuario)` e quando o app volta a ficar visível, se `usuario` existir, `navigator.onLine` for verdadeiro e `deveBuscar(...)` permitir.
- A hora da última busca fica no `localStorage` (`sobrou.bancoEm`), por aparelho. É gravada mesmo quando a busca falha, para não repetir a cada abertura.
- `paraBrutos`, depois `soNovos`, depois `montarLote`. Se sobrar alguma linha com `incluir: true`, guarda em `ui.bancoLote` e o Início mostra o aviso.
- Se a conferência de um arquivo (`ui.lote`) estiver aberta, a busca não mexe nela.
- `503 nao-configurado`: guarda em memória e esconde o botão e o aviso até recarregar.
- Erros e `avisos`: não aparecem no Início. Aparecem como uma linha na tela Importar ("A autorização do Nubank venceu. Renove no Meu Pluggy.").

### 4.4 Telas
- **Início:** acima do Raio-X, uma pílula "N novos do banco · Conferir" quando `ui.bancoLote` tem linhas. O toque faz `ui.lote = ui.bancoLote` e abre a aba Importar.
- **Importar:** botão "Buscar do banco agora", que ignora as 6 horas. Erro aqui aparece na hora (torrada). Se não houver nada novo: "Nada novo no banco."

### 4.5 Guardar o que veio do banco
- `montarLote` passa `bancoId` adiante em cada linha.
- Ao importar (`case "importar"`):
  - lançamento que veio do banco grava `bancoId`;
  - linha do banco que ficou **desmarcada**, inclusive a marcada como repetida, grava `estado.apagados["banco:" + bancoId] = agora`;
  - `ui.bancoLote` é limpo.
- `apagarLancamento` (`js/juntar.js`): se o lançamento tem `bancoId`, também grava `apagados["banco:" + bancoId]`.
- Não muda a junção da nuvem: `apagados` já é unido entre aparelhos, e as chaves `banco:…` nunca colidem com ids de lançamento.

### 4.6 Modo offline (`sw.js`)
- Ignora qualquer pedido para `/api/` (não responde, não guarda). A chamada já é POST, que o `sw.js` também ignora: são duas travas.
- `CACHE` passa para `painel-v5`, e `/js/banco.js` entra em `BASE`.

## 5. Erros

| Situação | O que o Rafael vê |
|---|---|
| Sem internet ou sem login | Nada. O app abre igual a hoje. |
| Função sem variáveis (`503`) | Nada. Botão e aviso somem. |
| Outro usuário (`401`) | Nada. Nenhum dado sai do servidor. |
| Autorização vencida (aviso) | Linha na tela Importar com o banco e "renove no Meu Pluggy" |
| Pluggy fora (`502`) ou rede caiu | Busca automática: linha na Importar. Botão: torrada "Não consegui falar com o banco agora." |
| Nada novo | Busca automática: nada. Botão: "Nada novo no banco." |

## 6. Testes (`node:test`, sem dependências)

- `testes/banco.test.js`:
  - `paraBrutos`: saída e entrada da conta, compra e estorno no cartão, com os casos reais anotados na sondagem;
  - `soNovos`: tira o que tem `bancoId` em lançamento e o que está em `apagados`;
  - `deveBuscar`: nunca buscou, antes de 6 horas, depois de 6 horas.
- `testes/api-banco.test.js`: a função com `fetch` simulado. Cobre:
  - método diferente de POST dá 405;
  - variáveis faltando dá 503;
  - sem crachá, crachá inválido ou outro id dá 401, **sem chamar o Pluggy**;
  - caso feliz com duas páginas;
  - a resposta não tem campos além dos seis permitidos;
  - item vencido vira aviso;
  - erro do Pluggy dá 502.
- `testes/juntar.test.js`: apagar lançamento com `bancoId` marca `banco:…`.
- `testes/inicio.test.js`: a pílula aparece com N linhas e some com zero.
- Teste de ponta a ponta, manual, no endereço de pré-visualização do Vercel com a conta real, antes de publicar em produção.

## 7. O que só o Rafael faz (com guia passo a passo)

1. Criar a conta em meu.pluggy.ai e conectar os bancos.
2. No painel do Pluggy (dashboard.pluggy.ai), com a mesma conta: adicionar o conector MeuPluggy e criar uma aplicação. Pegar o Client ID e o Client Secret.
3. Na demo da aplicação, conectar a conta escolhendo **MeuPluggy**. Anotar o código de cada item.
4. No Vercel, em Settings → Environment Variables, colar as 4 variáveis do §3. O id do usuário no Supabase eu consigo ler sem escrever nada.
5. Aprovar o deploy de pré-visualização, testar e aprovar a publicação.

## 8. Fora do escopo

- Gravar sozinho sem conferência, fila de pendentes, busca diária com o app fechado.
- Saldo, investimentos, previdência.
- Usar a categoria do Pluggy (as regras do Sobrou continuam mandando).
- Mais de um usuário ou contas de outras pessoas (exigiria o plano pago do Pluggy).
- Os avisos de design antigos do `index.html` (brilho e halo), que não têm relação com isto.

## 9. Riscos

- **O plano pessoal do Pluggy difere da documentação em detalhes.** Por isso o primeiro passo é a sondagem real (§3), antes de escrever a conversão.
- **Parcelas no cartão** podem vir como várias transações, uma por mês. Podem casar com uma parcela já cadastrada em Fixas (`casarComFixa` já trata isso) ou parecer gasto novo. A sondagem mostra o formato, e o teste cobre o caso.
- **O Pluggy pode mudar o plano grátis.** Se acontecer, a função devolve erro e o app continua igual a hoje: CSV e OFX continuam funcionando.
- **Dado bancário passa pela função.** Mitigado com: login conferido antes de tudo, resposta mínima, `no-store`, nada nos logs, `/api/` fora do cache offline.
- **O teste local** (`ferramentas/servir.mjs`) não roda `/api/`. A parte da função só é testada com o `fetch` simulado e na pré-visualização do Vercel.
