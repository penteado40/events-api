# Leitura da programação por query service e regra de alcance única

A pergunta "este Event item alcança esta pessoa, e o que dele ela vê?" aparece em quatro lugares: no Summary e na Timeline, na escrita (só abre um Request ou edita a própria Personal note quem o item alcança), no Change log (a Change aparece para quem o item alcançava antes ou depois dela) e na Notification e no Last seen (o que mudou para você). Decidimos que essa regra mora num **domain service puro**, que recebe um retrato do Event item (Draft, publicado ou Cancelled, Audience, quem está nos Fields de pessoas, visibilidade das Personal notes) e o vínculo da pessoa com o Event. O Summary e a Timeline **não passam pelas entidades**: um port de leitura carrega o Event inteiro como dados simples, e cada item passa pela regra. As escritas continuam pelas entidades.

## Regras

- Uma leitura de programação é sempre de um Event só, carregado inteiro e filtrado em memória. Um Event tem dezenas de Event items e de pessoas, não milhares. Nenhuma tela junta Event items de vários Events.
- A regra de alcance não vai para SQL nem para método de entidade. Repositório e port de leitura só trazem os dados.
- Cada Change grava quem o item alcançava antes e depois dela, calculado pela regra naquele momento. O Change log filtra por essas listas e nunca reconstrói o passado: quem sai do Event depois continua nelas, mas já não abre o Event.
- Uma única função de domínio calcula a diferença líquida das Changes de um Event entre dois instantes para uma pessoa. A Notification usa a janela de 10 minutos, e o Last seen usa do último Last seen até agora (riscado, novo e fantasma). Nada guarda um retrato por pessoa do que ela viu.

## Considered Options

- **Filtrar o Audience em SQL.** Descartado: o Change log e a Notification avaliam o estado de antes e de depois de uma Change, que não está no banco como linha consultável, e a regra acabaria escrita duas vezes, uma em SQL e outra em TypeScript.
- **Método na entidade (`eventItem.isVisibleTo(person)`).** Descartado: amarra a regra ao agregado hidratado, enquanto o cálculo do alcance de antes de uma Change precisa avaliar um estado que a entidade já deixou para trás. Na leitura, também obrigaria a hidratar entidades só para descartá-las.
- **Recalcular na leitura quem cada Change alcançou.** Descartado: exigiria o histórico da lista de Participants e de cada Audience. Gravar algumas dezenas de ids por Change é mais barato e não envelhece.
- **Guardar por pessoa um retrato do que ela viu (para o Last seen).** Descartado: cada edição atualizaria um retrato por Participant, e a regra de visibilidade voltaria a ter dois donos.

## Consequences

- A `arquitetura.md` ganha os ports de leitura: os repositórios servem às escritas e devolvem agregados; as telas de leitura usam um port no `application`, com implementação Prisma no `infrastructure`, que devolve dados simples.
- O retrato do Event item é um tipo do domínio, sem comportamento, montado tanto pela entidade (na escrita, antes e depois da mudança) quanto pelo port de leitura. O que se grava na Change é só o alcance resultante, não o retrato.
- O alcance gravado em cada Change é dado: mudar a regra de alcance depois não muda quem viu as Changes antigas.

## Emenda: novo e fantasma (PROJ-207, 2026-12-25)

O novo e o fantasma não saem do alcance gravado em cada Change: a entrada ou a saída de um Participant e a publicação do Event mudam o alcance de itens que não têm Change própria. A diferença líquida do alcance (`reachDifference`, ao lado de `netDifference`) desfaz as Changes desde o Last seen, chega ao Event como estava ali e aplica a mesma regra de alcance aos dois retratos. Deixa de valer, então, que uma única função calcula o riscado, o novo e o fantasma: são duas, sobre as mesmas Changes. Isso não contraria "o Change log nunca reconstrói o passado": o log continua filtrando pelas listas gravadas, e nenhum retrato por pessoa é guardado.

- **O fantasma é o item como estava no Last seen**, não no instante em que a pessoa o perdeu: nada posterior ao Last seen aparece nele.
- **Os Fields de um item apagado vêm das Changes dele**, desde a criação, porque a Change da remoção guarda só o cabeçalho. Por isso o port de leitura traz também as Changes anteriores de Audience e de Fields dos itens que mudaram desde o Last seen, e as de Participants: até o PROJ-258, quem saía dos Participants saía dos Audiences escolhidos sem Change do item.
- **Contrato, só com acréscimos:** `isNew` em cada item de `generalInfo`, `timeline` e `summary`, e `removed` na raiz (vazio quando não há), com o item sem `marks`, `isNew`, `highlight` e `audience` (o `audience` dos outros itens só vem para o Super admin e os Owners; ausente quer dizer "não informado"). O fantasma nunca vem nas outras listas: um app que não o conhece o mostraria como item normal.
- **A produção vê o Draft**, então para ela um Draft criado é novo e um Draft apagado é fantasma.
- **Quem mudou de papel no Group depois do Last seen não vê riscado, novo nem fantasma até abrir o Event de novo**, nos dois sentidos (virou Owner ou deixou de ser): não há como saber o que a pessoa via com o outro papel, e é melhor faltar uma marca do que mostrar um valor que ela nunca viu. O instante vem de `group_members.updatedAt`, que só muda com o papel ou na entrada (`roleSince`), sem histórico de papéis. Efeito aceito: quem saiu do Group e voltou, mesmo sempre como Viewer, também não vê nada até abrir, porque a linha antiga foi apagada e não diz que papel era.
- **Caso aceito: o papel que muda entre a leitura da programação e o POST do Last seen.** O Last seen fica posterior à mudança de papel, embora a pessoa tenha lido com o papel antigo, e a leitura seguinte a compara como se já o tivesse. Quem acabou de virar Owner pode então receber como fantasma um item que nunca viu. Não há vazamento de acesso, porque um Owner já alcança tudo, e o fantasma some na visita seguinte.
- **Personal notes:** as Changes dos Fields as trazem, e o fantasma filtra as privadas, como a programação (emenda do PROJ-204, abaixo).
- **O que estava em Draft no Last seen é só novo, nunca riscado, para quem não é da produção (PROJ-209).** O alcance gravado na primeira Change do item não basta: a publicação do Event não é Change dos itens, e a primeira deles pode vir depois dela, já alcançando a pessoa. Por isso `netDifference` olha também em que estado o Event estava no Last seen. Onde e quando do Event seguem riscados no cabeçalho mesmo em Draft, porque todo Group member já os via.

## Emenda: Personal notes (PROJ-204, 2026-12-26)

A regra de alcance decide também quais Personal notes de um Field de pessoas cada pessoa vê (`peopleAsSeenBy`): a produção, todas; com `ALL`, todos que o item alcança; com `PRIVATE`, só a própria, e a de um nome solto só a produção.

- **A Change `field` guarda todas as notas, e o filtro é na leitura.** O alcance gravado diz quem vê a Change, não o que vê dela. Por isso o valor de uma Change `field` nunca sai da API sem passar por `keptFieldAsSeenBy` (no riscado) ou por `fieldAsSeenBy` (no fantasma, que remonta o Field das Changes), o que vale também para o Change log e as Notifications quando existirem.
- **A diferença líquida filtra antes de comparar.** Mudar a nota privada de outra pessoa não deixa marca nenhuma, e a nota que a pessoa não vê vem `null`, igual a não haver nota. Mudar só quem vê as notas também não é marca por si: aparece só pelas notas que a pessoa passou a ver.
- **Um valor antigo só mostra as notas de todos se o Field era `ALL` naquele momento e é `ALL` agora** (ou era, quando foi apagado). Nota que era privada nunca foi vista, e quem perdeu o direito não recebe mais as antigas, nem no riscado nem no fantasma.
- **Uma entrada sem `personalNote` ao editar mantém a nota da pessoa; `null` a apaga.** Um app que não conhece as notas manda a lista inteira sem elas, e não pode apagá-las em silêncio. O limite: renomear um nome solto é tirar um nome e pôr outro, e a nota só vai junto se for enviada (mudar só maiúsculas a mantém).
