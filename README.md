# Meu Porquinho (celular)

App de finanças pessoais que roda no navegador do celular (instale pelo Safari: Compartilhar → Adicionar à Tela de Início).

- Não tem nenhum dado aqui: os dados e a chave da Pluggy ficam só no aparelho de quem usa.
- A sincronização é feita direto do celular para a API da Pluggy.

## Telas

- **Início**: tendências. Compara os 3 últimos meses completos com os 3 anteriores e mostra o que está crescendo, o que está diminuindo e o que foi pico de um mês só.
- **Gastos**: cada mês em detalhe, por categoria e por loja.
- **Lançamentos**: busca e correção de categorias.
- **Mais**: futuro, parcelas, assinaturas e fixos, investimentos, viagens, mês detalhado, 12 meses e bancos.

Investir não conta como gasto: a sobra do mês é renda menos gastos.

## Como os dados ficam certos

O banco decide **quais** lançamentos existem; o app guarda por cima só o que é decisão de quem usa (categoria, viagem, mês, apagados).

- **Mês da fatura** (`leitor.js`): vale a fatura que o banco informa em cada compra (`billId`). Sem isso, o app procura os dias de fechamento que fazem a soma, com as parcelas, bater com o total de cada fatura. Se o banco corrigir, o mês do lançamento acompanha.
- **Conciliação** (`banco.js`): o mesmo lançamento lido por dois caminhos fica um só. A regra de qual fica é igual em todos os aparelhos; `state.mesmos` guarda o código que saiu e `state.apagados` o que foi apagado à mão. Na dúvida, não junta.
- **Troca de código**: quando o banco troca o código de uma compra (de pendente para confirmada), as marcações passam para a nova.
- **Conferência** (Mais → Conferência): compara o app com o total de cada fatura e com o saldo das contas, e mostra o que não bate.
- **Cópias de segurança**: antes de cada sincronização com mudanças, só no aparelho (as 3 últimas e uma por dia, até 7).
