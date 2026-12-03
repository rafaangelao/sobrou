# Aba do Cartão: faturas, o que pagar e parcelas

Data: 2026-12-03 · Branch: em cima de `feat/extrato-do-banco` (usa `api/banco.js` desse branch)

## 1. Objetivo

Uma aba só do cartão de crédito, com **a próxima fatura de cada cartão e o vencimento**, as faturas por mês e o que está parcelado. Os números vêm do banco, pelo mesmo Meu Pluggy do extrato.

**O que o Rafael disse**
- Quer "uma aba apenas para o cartão de crédito, que me mostre a fatura dos meses, o que eu tenho que pagar, o que está parcelado e etc".
- No topo da aba: **a próxima fatura de cada cartão, com o valor e o vencimento**.
- O Nubank vence no **dia 6**. O Inter vence no **dia 10**.
- Escolheu o caminho 1: a aba lê o que o banco manda e guarda uma cópia no aparelho, sem mexer nos lançamentos.
- Aprovou as partes 1 (dados) e 2 (tela) do desenho e pediu esta especificação depois de ver as partes 3 (erros) e 4 (testes).

**Suposições**
- Vale para os dois cartões ligados hoje (Nubank e Inter). Se ele ligar outro no Meu Pluggy, o cartão novo aparece sozinho.
- A aba só mostra: não paga nem marca fatura como paga.
- As compras continuam entrando no Extrato pela conferência, como hoje. A aba é outra forma de ver o mesmo dinheiro, e a conta do "sobrou" não muda.
- O mês da fatura que o banco manda (`"2026-12"`) é o mês do vencimento. Na sondagem, a fatura fechada do Inter tem vencimento 10/11, fechamento 03/11 e compras de novembro.

**O que a sondagem real mostrou (03/12/2026)**

| | Nubank | Inter |
|---|---|---|
| `creditData.creditLimit` e `availableCreditLimit` | vêm | vêm |
| `creditData.balanceDueDate` e `balanceCloseDate` | vazios | só o vencimento da fatura passada |
| `GET /bills?accountId` | 200, nenhuma fatura | 200, uma fatura fechada (`dueDate`, `billClosingDate`, `totalAmount`, `minimumPaymentAmount`, `payments`) |
| `creditCardMetadata.billForecastDate` | `"2026-12"` em todas as 7 compras | `"2026-11"`, `"2026-12"`, `"2027-01"` em todas as 25 |
| parcelas (`installmentNumber`/`totalInstallments`) | nenhuma nos últimos 40 dias | 2 (1/2 e 2/2) |
| `billPostDate` | data em que a compra entrou, não serve para separar faturas | idem |

**Pronto quando**
- Mais → Cartão abre a aba, e no topo cada cartão mostra o valor da próxima fatura e o vencimento.
- Os totais da fatura a pagar batem com o app do Nubank e do Inter, conferido na pré-visualização com os dados reais.
- As parcelas futuras aparecem nos meses certos, sem contar duas vezes.
- Sem internet, a aba mostra a última cópia com "Atualizado há X".
- A conferência do extrato continua recebendo só os últimos 40 dias.
- Todos os testes antigos e os novos passam.

## 2. Como os dados andam

```
abrir o app (a cada 6 h) ou tocar em Atualizar
  → nuvem.buscarBanco() → POST /api/banco (o mesmo de hoje)
  → resposta { transacoes, avisos, cartoes }
       transacoes → conferência (igual a hoje, só 40 dias)
       cartoes    → localStorage "sobrou:cartao" (só neste aparelho)
  → aba Cartão = js/cartao.js (contas puras) sobre a cópia + o dia de vencimento
```

Nenhuma chamada nova ao banco, nenhuma tabela nova no Supabase, nenhuma dependência nova.

## 3. A função no servidor: `api/banco.js`

- **Janela:** cada conta `CREDIT` é buscada com `MAX_DIAS` (90 dias). Conta `BANK` continua com a janela de hoje (`desde` ou 40 dias).
- **`transacoes`:** só recebe compras do cartão a partir do início da janela de 40 dias. A conferência não vê compras de setembro e outubro.
- **Faturas fechadas:** `GET /bills?accountId=<id>` por cartão. Se der erro, o cartão segue sem fatura fechada e o extrato não cai.
- **`cartoes`**, um por conta `CREDIT`:

```js
{
  id: "<account id do Pluggy>",          // chave do dia de vencimento no aparelho
  nome: c.name || "",                     // o app mostra "Cartão 1", "Cartão 2" se vier vazio
  limite: creditData.creditLimit ?? null,
  disponivel: creditData.availableCreditLimit ?? null,
  janelaDe: "2026-09-04",                 // início dos 90 dias
  fechadas: [{ mes: "2026-11", vencimento: "2026-11-10", fechamento: "2026-11-03",
               total: 1234.56, minimo: 123.45 }],   // de /bills; mes = mês do dueDate
  compras: [{ id, data: "2026-11-28", descricao, valor: 42.9 /* sempre positivo */,
              tipo: "DEBIT" | "CREDIT", fatura: "2026-12" | null,
              parcela: { n: 1, de: 2 } | null }],
}
```

- `fatura` vem de `creditCardMetadata.billForecastDate` quando bate com `^\d{4}-\d{2}$`. Senão, `null`.
- `parcela` só vem quando `totalInstallments > 1`.
- Um aviso de item vencido (`avisos`) continua igual. O cartão desse item não vem em `cartoes`.

## 4. No app

### 4.1 Módulo novo `js/cartao.js` (puro e testado)

- `ehPagamentoDaFatura(t)`: `CREDIT` cuja descrição normalizada contém "pagamento". A regra que já está em `paraBrutos` (`js/banco.js`) passa a usar esta função, ficando num lugar só.
- `mesDaCompra(c)`: devolve `c.fatura`, ou o mês de `c.data` quando `fatura` é `null`.
- `vencimento(mes, dia)`: devolve `"aaaa-mm-dd"`. Um dia maior que o último dia do mês vira o último dia (31 em fevereiro → 28 ou 29).
- `diaPadrao(cartao)`: devolve o dia do `vencimento` da fatura fechada mais recente, ou `null`.
- `projetarParcelas(compras)`: para cada compra `n/de` com `n < de`, cria `n+1 … de` nos meses seguintes, com o mesmo valor e a marca `projetada: true`. Não cria uma parcela que o banco já mandou: mesma descrição sem o "n/m" do fim, mesmo `de`, mesmo mês de início (mês da fatura menos n − 1) e mesmo valor em reais inteiros. Os centavos ficam fora da comparação, porque a primeira parcela às vezes tem alguns a mais; o valor inteiro separa duas compras diferentes na mesma loja, e o mês de início separa a mesma compra feita de novo. Duas compras iguais no mesmo mês projetam as duas.
- `faturas(cartao, { dia, hoje })`: devolve uma lista de meses, cada um com:

```js
{ mes, vencimento /* null sem dia */, total, situacao: "passada" | "a pagar" | "futura",
  oficial: true /* total veio de /bills */, compras: [...] }
```

  - **total:** a soma das compras `DEBIT` menos as `CREDIT` (estornos), sem `ehPagamentoDaFatura`.
  - **total oficial:** quando existe fatura fechada daquele mês em `fechadas`, o total dela vale e `oficial: true`.
  - **meses que entram:** só os completos, ou seja, mês ≥ mês de `janelaDe` + 2. Entram também a fatura a pagar e as futuras com parcelas.
  - **situação:**
    - "a pagar" é o primeiro mês com vencimento ≥ hoje;
    - os anteriores são "passada" e os seguintes são "futura";
    - sem dia de vencimento, "a pagar" é o mês corrente.
- `parcelados(cartao, { dia, hoje })`: uma linha por compra parcelada com:
  - descrição, valor da parcela, parcela atual (a da fatura a pagar, ou a última que o banco mandou);
  - `falta` = soma das parcelas na fatura a pagar e nas futuras;
  - `termina` = mês da última parcela.

### 4.2 Busca (`js/painel.js`)

- `buscarDoBanco` grava `r.cartoes` em `sobrou:cartao`, como `{ versao: 1, em: <agora>, cartoes }`, toda vez que a busca dá certo. Uma resposta sem `cartoes` não apaga a cópia.
- O botão Atualizar da aba chama uma busca manual que **não abre a conferência**. Ela só atualiza a cópia e redesenha a aba. O aviso "N novos do banco" do Início continua funcionando.
- O dia do vencimento fica em `sobrou:cartaoVenc` como `{ "<id do cartão>": 6 }`. Só aceita inteiro de 1 a 31.

### 4.3 Tela nova `js/telas/cartao.js` + `TELAS.cartao`

- **Navegação:**
  - `cartao` entra em `SUBTELAS` (`js/navegacao.js`), o que mantém o destaque da barra em Mais;
  - item novo no Mais: "Cartão · Faturas e parcelas", que só aparece quando a função do banco está ligada (`!bancoDesligado`);
  - ícone novo `cartao` em `js/icones.js`.
- **Seções, de cima para baixo:**
  1. **A pagar:**
     - um bloco por cartão com o nome, o valor da fatura a pagar e "vence 06/12, em 3 dias";
     - tom de alerta a 2 dias ou menos, e "venceu dia 6" depois;
     - no fim, o total dos cartões;
     - sem dia de vencimento: campo "Em que dia vence?". Tocar na data também abre o mesmo campo;
     - fatura vazia: "Nada nesta fatura".
  2. **Limite:** barra fina por cartão, com "R$ X livres de R$ Y". Não aparece se `limite` vier `null`.
  3. **Faturas:**
     - uma linha por mês com o total de cada cartão e a etiqueta (passada, a pagar, futura);
     - tocar abre as compras (data, descrição, valor, "2/5");
     - a parcela projetada aparece mais apagada;
     - o total oficial ganha a marca "valor do banco".
  4. **Parcelado:** as linhas de `parcelados` e o total que falta.
  5. **Rodapé:** "Atualizado há X" + botão **Atualizar**.
- **Visual:** usa as classes e as cores que já existem. As classes novas têm prefixo `cc-`, porque `.cartao` já é o bloco de seção do app. Os valores passam por `marcarValores`, então "esconder valores" vale aqui.
- **Modo offline:** `sw.js` ganha `/js/cartao.js` e `/js/telas/cartao.js` em `BASE`, e `CACHE` passa para `painel-v6`.

## 5. Erros

| Situação | O que a aba faz |
|---|---|
| Nunca buscou neste aparelho | "Ainda não busquei seu cartão" + **Buscar agora** |
| Sem internet ou o banco falhou | Mostra a cópia com "Atualizado há X" e "Não consegui atualizar agora" |
| Autorização do Meu Pluggy venceu | Mostra o aviso que já existe ("A autorização do … venceu. Renove no Meu Pluggy") e a cópia antiga |
| Saiu da conta | Mostra a cópia (os dados continuam no aparelho, como no resto do app) e "Entre para atualizar", com link para Conta e nuvem |
| Função desligada (`nao-configurado`) | O item Cartão não aparece no Mais. Se a aba for aberta pela URL ou pelo estado salvo, volta para o Início |
| Compra sem `fatura` | Entra pelo mês da data (`mesDaCompra`) |
| Cópia ilegível ou `versao` diferente | É descartada e a aba pede **Buscar agora** |
| Dia de vencimento fora de 1–31 ou não numérico | Não salva e o campo fica marcado |

## 6. Testes (`node:test`, sem dependências)

**`testes/cartao.test.js`** (novo), com compras no formato da sondagem:
- a fatura soma `DEBIT` e desconta estorno `CREDIT`;
- "Pagamento recebido" e "PAGAMENTO TRANSPORTE" ficam fora; IOF e juros entram;
- compra 2/5 em dezembro projeta 3/5, 4/5 e 5/5 em janeiro, fevereiro e março;
- parcela que o banco já mandou não é projetada de novo, e "LOJA 1/2" e "LOJA 2/2" contam como a mesma compra;
- com `janelaDe` 2026-09-04, novembro entra e outubro não;
- a fatura fechada de `fechadas` vale mais que a soma e vem com `oficial: true`;
- `vencimento("2027-02", 31)` dá `"2027-02-28"`, e `vencimento("2028-02", 31)` dá `"2028-02-29"`;
- situação: com hoje 03/12 e dia 6, dezembro é "a pagar"; com hoje 07/12, dezembro é "passada" e janeiro é "a pagar"; sem dia, "a pagar" é o mês corrente;
- compra sem `fatura` cai no mês da data;
- `diaPadrao` lê o dia da última fatura fechada e dá `null` sem fatura;
- `parcelados`: `falta` e `termina` corretos.

**`testes/banco.test.js`:** `paraBrutos` continua passando, agora usando `ehPagamentoDaFatura`.

**`testes/api-banco.test.js`** (já existe):
- o cartão é pedido com `dateFrom` de 90 dias e a conta corrente com 40;
- `transacoes` não leva compra do cartão anterior a 40 dias;
- `cartoes` vem com `limite`, `disponivel`, `fechadas` (de `/bills`), `fatura` e `parcela`;
- `billForecastDate` fora do formato vira `fatura: null`;
- `/bills` com erro 500 não derruba a resposta (o cartão vem com `fechadas: []`).

**Pré-visualização do Vercel**, com os dados do Rafael:
- abrir Mais → Cartão;
- conferir o valor e o vencimento da próxima fatura contra o app do Nubank e do Inter;
- conferir os nomes dos cartões, o Atualizar e o modo sem internet.

## 7. O que só o Rafael faz

- Informar o dia de vencimento do Nubank na aba, uma vez por aparelho. O do Inter já vem da fatura fechada.
- Conferir os totais na pré-visualização contra os apps dos bancos.
- Dar ok para commit, push e deploy, cada um na hora.

## 8. Fora do escopo

- Aviso da fatura no Início.
- Gráfico de evolução das faturas.
- Fatura separada por categoria.
- Marcar fatura como paga, ou ler os pagamentos para dizer "paga".
- Histórico além dos 90 dias.
- Guardar a fatura e a parcela nos lançamentos (caminho 2).
- Levar o dia de vencimento para a nuvem.

## 9. Riscos

- **Nome do cartão:** o conector dos dois aparece como "MeuPluggy", e não sei o que vem em `account.name`. Se vier vazio, a aba mostra "Cartão 1" e "Cartão 2". Confiro na pré-visualização.
- **Total diferente do banco:** a fatura a pagar é soma das compras. Juros ou ajustes que o banco não manda como compra podem deixar o total um pouco diferente do app do banco. Só a fatura fechada do Inter tem valor oficial.
- **Mês da fatura = mês do vencimento:** a suposição se apoia na fatura do Inter. Se o Nubank usar o mês do fechamento, o vencimento de uma fatura que fecha num mês e vence no outro sai um mês adiantado. Confiro na pré-visualização: a fatura de `2026-12` do Nubank deve vencer em 06/12.
- **Borda da janela de 90 dias:** perto do fim do mês, a primeira fatura completa pode perder 1 ou 2 dias de compras do Nubank (fechamento perto do dia 30). Se aparecer, a regra passa para mês de `janelaDe` + 3.
- **Mais páginas por busca:** 90 dias de cartão em vez de 40 dobram as páginas do cartão, cerca de 1 a 2 páginas a mais por busca. Fica dentro do limite de `MAX_PAGINAS`.
- **Branch:** esta aba depende do `api/banco.js` que ainda está no PR do extrato. Se o PR mudar, esta parte acompanha.
