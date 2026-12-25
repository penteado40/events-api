# Spec: Inventory de equipamentos e Field de cases

> Status: **aprovada pelo Felipe em 25/12/2026**. Origem: [PROJ-315](https://flpenteado.atlassian.net/browse/PROJ-315), entrevista de 24 e 25/12/2026. Vale para a events-api e para o events-expo. Termos em [`CONTEXT.md`](../CONTEXT.md); permissões no [ADR-0022](adr/0022-equipe-tecnica-e-aprovacao-do-inventario.md).

## Problema

A equipe que leva o próprio equipamento controla o kit em PDFs e planilhas. No Vocal Livre, o inventário de novembro de 2026 lista 12 volumes e 183,2 kg, e a planilha do navio, 17 volumes e 258,2 kg. São dois documentos feitos à mão sobre o mesmo kit, e nenhum responde rápido "quantos receptores temos e em que case eles estão?" ou "o que vai neste show?".

## Para quem

Equipes com **um kit só, que atendem um evento por vez**: a técnica de um grupo artístico ou uma equipe de áudio independente. Não atende locadoras, que dividem o estoque entre eventos simultâneos.

## Solução

O Group cadastra uma vez os seus Cases e Equipments no **Inventory**. Em cada Event, a produção escolhe os Cases que vão, num **Field de cases** de um Event item. O Field guarda uma cópia, ajustável só para aquele show. Quem é do **Technical team** cuida do kit, e as mudanças feitas por quem não é passam por uma **Proposal**.

## Cadastro

| Case | |
| --- | --- |
| Identificação ("Case 1") | obrigatória |
| Modelo ("Pelican 1607 Air") | opcional |
| Comprimento, largura e altura | opcionais, especificação |
| Peso fechado | opcional, especificação |

| Equipment | |
| --- | --- |
| Nome ("Receptor QLXD4") | obrigatório |
| Quantidade | obrigatória, por Case ou sem Case |
| Categoria ("Microfones") | opcional |
| Marca, modelo, consumo e voltagem | opcionais, especificações |

- Um Equipment é cadastrado uma vez e distribuído em um ou mais Cases, com a quantidade em cada um. O total é a soma.
- Um instrumento é um Equipment, e a capa dele, um Case.
- A categoria é escolhida entre as já usadas no Group ou digitada na hora. O que não tem categoria aparece em "Sem categoria", no fim.
- Valores em dinheiro não são guardados.

## As duas visões

A mesma informação aparece de dois jeitos, no Inventory e no Field de cases:

- **Por equipamento**, agrupada por categoria: "Receptor QLXD4: 14 no total, 8 no Case 1 e 6 no Case 2".
- **Por case**: "Case 2 · Pelican 1607 Air: 6 receptores QLXD4 e 1 distribuidor de energia".

As especificações abrem ao tocar na linha. O total de volumes aparece para todos, e o peso total, só para quem vê especificações. Se faltar o peso de algum Case, o total diz quantos estão sem peso.

## Quem vê

| | Cases, Equipments e quantidades | Especificações |
| --- | --- | --- |
| Owner | sim | sim |
| Viewer do Technical team | sim | sim |
| Outros Viewers | sim | não |
| Event manager | só no Event | só onde é Item lead |
| Event guest | só no Event item que o alcança | não |

No Event vale antes o alcance do Event item: quem ele não alcança não vê o Field. A API não envia as especificações a quem não pode vê-las, nem no Change log.

## Quem muda

| | Inventory e Item templates | Field de cases no Event | Decide uma Proposal |
| --- | --- | --- | --- |
| Owner do Technical team | edita | edita | sim |
| Outros Owners | propõem | propõem | não |
| Viewer do Technical team | não | não | sim; no Event, só se o item o alcança |
| Event manager Item lead | não | propõe | não |

Sem nenhum Owner no Technical team, não há Proposal: os Owners editam direto, e o Event manager também, no Event item de que é Item lead.

## Field de cases no Event

- É um tipo de Field, com nome, ordem, Highlight e as regras de Audience, Draft e Notification dos demais.
- Escolher um Case copia o que ele tem naquele momento. A cópia guarda **de qual Case ou Equipment do Inventory veio**, só como referência: mudar o Inventory não altera Events já criados.
- Na cópia dá para tirar e incluir Cases, mudar quantidades, mover Equipments entre Cases, corrigir especificações, levar Equipment sem Case e acrescentar avulsos (uma caixa alugada). O avulso nunca entra no Inventory.
- Um Item template pode trazer um conjunto de Cases ("Show de avião", "Navio"). Ele guarda **quais** Cases vão, e o Event recebe o conteúdo que o Inventory tiver na criação. Essa cópia entra sem Proposal; o que fugir dela segue a tabela acima.

## Proposal

- É um pacote de mudanças com um recado opcional. Só quem propôs e quem pode decidir a veem. Os demais continuam vendo a versão atual.
- **Uma por vez em cada lugar**: um Case, um Equipment, os cases de um Item template ou um Field de cases. Uma Proposal no Inventory reserva todos os Cases e Equipments que toca.
- Quem decide aceita tudo, recusa tudo ou escolhe **linha a linha**, e envia uma vez, com motivo opcional para o que recusou. A primeira decisão encerra a Proposal.
- Linhas que dependem uma da outra são decididas juntas (criar o Case 18 e pôr o piano nele).
- Quem propôs pode retirá-la. O que foi recusado pode ser proposto de novo.
- Se alguém editar direto um lugar da Proposal, ela cai.

### Avisos

Saem na hora, fora das Notifications do Event e pelo canal que cada um escolheu, como as mensagens de um Request:

| Quando | Avisa |
| --- | --- |
| Proposal enviada | quem pode decidi-la |
| Proposal decidida | quem propôs, com o resultado e o motivo |
| Proposal que caiu | quem propôs |

O que é aceito num Event vira Change e segue as Notifications normais. No Inventory, ninguém mais é avisado. Não há lembrete automático.

## Apagar

- Apagar um Case deixa os Equipments dele sem Case e o tira dos Item templates.
- Apagar um Equipment o tira de todos os Cases do Inventory.
- Nos dois casos, os Events já criados não mudam.

## Sem conexão

O Field de cases acompanha a leitura do Event já salva no aparelho. O Inventory exige conexão.

## Regras fechadas ao escrever

Não passaram pela entrevista; o Felipe as aprovou com a spec:

1. O peso total é tratado como especificação, porque soma os pesos dos Cases.
2. O Item template guarda quais Cases vão, sem ajustes de conteúdo próprios.
3. Um Saved field não pode ser do tipo cases: o Item template já cobre os conjuntos prontos.
4. As Proposals de um Event caem se ele, ou o Event item, for cancelado, ou se o Field for apagado.
5. Se o Technical team ficar sem nenhum Owner, as Proposals abertas caem, e quem propôs passa a poder editar direto.
6. A identificação do Case é única no Group.

## Fora desta entrega

- **Próximos passos:** Field de arquivo (PDF), útil para a equipe que recebe o rider do artista; exportação em PDF de um Event item e de um Item template.
- **Não previstos:** número de série e controle por unidade, manutenção, saída e volta de equipamento, aviso de Case em dois Events no mesmo período, valores, importação de planilha, Event de mais de um Group e cadastro aberto de Groups.

O rider e o mapa de palco não precisam de spec: são um Item template com um Field por seção e um Field de fotos (PROJ-261 a PROJ-264).

## Ordem sugerida

1. Inventory: cadastro, as duas visões, e a marca de Technical team com a leitura filtrada. Já nasce com a edição só para Owners do Technical team (ou todos, se não houver nenhum).
2. Field de cases no Event item, com cópia e ajustes, sob a mesma trava.
3. Conjunto de Cases no Item template. Depende do PROJ-261 e do PROJ-262.
4. Proposal e avisos. O canal dos avisos depende do que já existir de push e email para Requests.

O rider continua na frente do Inventory, como decidido.

## Critérios de aceite

- [ ] Os 17 volumes da planilha do navio cabem no Inventory, e as duas visões mostram 17 volumes e 258,2 kg.
- [ ] "Receptor QLXD4" mostra 14 no total, 8 no Case 1 e 6 no Case 2.
- [ ] Um Viewer fora do Technical team não recebe peso, medidas, marca, modelo do Equipment, consumo nem voltagem em nenhuma resposta da API.
- [ ] Mudar um Case no Inventory não altera um Event já criado, e ajustar a cópia não altera o Inventory.
- [ ] A mudança de um Owner fora do Technical team só vale depois de aceita, e aceitar parte dela aplica só essa parte.
- [ ] Num Group sem Technical team, qualquer Owner edita direto.
