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

## Posso comprar?

`comprar.js` simula uma compra mês a mês: renda (com a data em que cada fonte acaba), mês típico, parcelas que faltam e dinheiro que sai rápido (contas + investimentos marcados como D+0).

- **Sim**: a reserva mínima (`state.settings.reservaMeses`, 6 meses por padrão) continua de pé, ou a compra cabe na sobra e metade da reserva fica de pé, mesmo num mês ruim. **Aperta** e **melhor não** são os casos abaixo disso.
- **O melhor jeito**: você marca o que o site oferece (desconto no Pix, sem juros em até N vezes, com juros) e o app testa cada possibilidade. Ganha a que menos pesa; no empate, a mais barata em dinheiro de hoje, contando o que o D+0 renderia. Ganho de poucos reais não vira parcela, e pagar juros é sempre a última opção.
- **Suas compras** (`state.compras`): "comprei" reserva o valor até a cobrança aparecer no banco; depois ele conta pelo extrato ou pela fatura. "Não comprei" e "a decidir" não reservam nada.
- **Rendimento do D+0** (`state.cotas`): medido pelo valor da cota a cada leitura, já sem imposto. Cada real rendido paga uma compra só.
- Comprar conta como gasto, venha o dinheiro de onde vier. A lista não muda a renda, o gasto nem a sobra.
