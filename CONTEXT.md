# events-api

Plataforma de programação para grupos artísticos e equipes técnicas de eventos ao vivo: a produção monta cada Event (ensaios, gravações, viagens com atividades e deslocamentos) e cada integrante vê a própria programação. Substituiu, antes de entrar em produção, o desenho anterior de sites de eventos com convidados (RSVP, lista de presentes), que continua na `fawedding-api`.

## Grupos e eventos

**Group** (grupo):
A unidade de tenant da plataforma: um grupo artístico (ex.: o Vocal Livre) ou uma equipe técnica com kit próprio (ex.: uma equipe de áudio), com os seus integrantes e a sua produção. Todo Event pertence a exatamente um Group.
_Avoid_: banda, companhia, coral (são tipos de Group), tenant, organização

**Event** (evento):
Qualquer compromisso de um Group, de um ensaio de uma tarde a uma viagem de vários dias. Tem só onde (uma cidade ou um local) e quando (o período, com o fuso padrão do lugar); todo o resto é Event item. Uma viagem é só um Event com deslocamentos.
_Avoid_: Trip, viagem (como conceito separado), agenda (lembra calendário), compromisso, turnê

**Event item** (item do evento):
Cada peça da programação de um Event: um acontecimento com data e hora (uma apresentação, uma saída, um voo), um acontecimento só com data (o dia livre, o almoço com horário a confirmar) ou uma informação sem data, que vale para o Event inteiro (o que levar, contato da produção, voltagem). O lugar do item (só o nome) é onde a pessoa precisa estar na hora marcada (no translado, o ponto de saída); o endereço é um Field de endereço. A hora é só a de início, sempre a do lugar onde ele acontece, nunca convertida para onde a pessoa está; fim, chegada ou check-out são Fields de texto, e um hotel de vários dias vira um item de check-in e outro de check-out, ou uma informação sem data. O dia de um Event item é a data dele no calendário, sem exceção (o translado de 00:40 depois do show de sábado é de domingo), e pode cair fora do período do Event (a Técnica que viaja um dia antes). Onde a hora não decide a ordem (entre os itens sem data, entre os do mesmo dia sem hora e entre os de mesma hora), vale a ordem da produção, e mudá-la é uma Change que só a produção vê.
_Avoid_: Activity, atividade, apresentação, show (são tipos de Event item), Appearance, item do roteiro

**Draft** (rascunho):
Um Event ou Event item que a produção ainda não liberou. Um Event nasce em Draft: todo Group member já vê onde e quando, mas nenhum Event item dele aparece. Um Event item em Draft só os Owners e o Item lead dele veem, mesmo num Event publicado. Num Event em Draft, o Event item nasce publicado; num Event publicado, nasce em Draft. Publicar e voltar ao Draft vale nos dois sentidos.
_Avoid_: oculto, privado, pendente

**Cancelled** (cancelado):
Um Event ou Event item que não vai mais acontecer, mas continua visível com o selo de cancelado e congelado até a produção descancelá-lo, o que o devolve ao estado anterior. A única exceção ao congelamento do Event é a saída do Group: quem sai ou é removido do Group deixa de ser Participant também do Event Cancelled que ainda não acabou; a produção não tira ninguém dele à mão. Um Event pode ser cancelado em Draft (a data dele já era visível); um Event item, só depois de publicado (um Draft que não vai acontecer é apagado). Ocupar a data com outro compromisso é criar um Event novo, e o cancelado fica ao lado.
_Avoid_: excluído, removido, adiado

**Finished event** (evento finalizado):
Um Event cujo período já terminou. Não é um estado que alguém muda: nada acontece com ele, e ele continua visível e editável (ex.: subir as fotos do show depois da viagem).
_Avoid_: encerrado, concluído, arquivado

**Archived event** (evento arquivado):
Um Event finalizado ou Cancelled que um Owner tirou de vista: só os Owners o veem, editam e desarquivam; Viewers, Event managers e Event guests deixam de vê-lo. Não muda o estado do Event nem o congela. Um Event futuro e ativo não pode ser arquivado: ele é editado ou cancelado.
_Avoid_: congelado, encerrado, finalizado

**Saved place** (lugar salvo):
Um lugar que um Group usa com frequência (a sede, o ponto de saída, um aeroporto), com nome, endereço e fuso. Escolhê-lo num Event item só copia esses dados (o nome e o fuso para o lugar do item, o endereço para um Field de endereço): editar o Saved place depois não muda nenhum Event item.
_Avoid_: Venue, local (é o que o Event item guarda), endereço

**Field** (campo):
Uma informação livre dentro de um Event item, com um nome e um valor de um único tipo: texto, pessoas, endereço, fotos ou cases (ex.: "Obs: despachar som", "Carro 1 - EC: Matias, Jacque", a paleta de roupa). A produção escolhe quais Fields cada Event item tem e como se chamam; um Event item pode ter vários, de tipos diferentes, mas um Field nunca mistura tipos. Lista, telefone e link são Fields de texto. Um Field de endereço guarda um endereço em texto livre (sem coordenadas), com a ação "Abrir no mapa", que busca o texto no app de mapas; o nome padrão é "Endereço" e a produção pode mudá-lo. Cada foto de um Field de fotos pode ter uma legenda curta (ex.: "Azul petróleo #1F4E5F" sob a foto da roupa). Um Field de cases guarda os Cases e Equipments que vão naquele Event, copiados do Inventory e ajustáveis só ali, inclusive com avulsos que não estão no Inventory (ex.: uma caixa alugada); mudar o Inventory depois não o altera. Um Field de pessoas aceita, além de Users, nomes soltos (loose names) de quem não tem login (ex.: o motorista local), que só aparecem ali. Um nome solto nunca vira User sozinho: a produção pode vinculá-lo a um User, o que troca o nome por essa pessoa (um Participant) em todos os Fields do Event, inclusive os dos Event items Cancelled, como exceção ao congelamento deles; num Event Cancelled, não. No Field em que a pessoa já está, o nome só sai. A Personal note do nome solto passa para a pessoa.
_Avoid_: atributo, propriedade, bloco

**Item template** (modelo de item):
Um Event item de molde de um Group (ex.: "Saída terrestre" com Local em Highlight e os Fields de pessoas Carro 1 e Carro 2), escolhido ao criar um Event item. Traz o nome do item, o Highlight do item, os Fields (com ou sem valor, Highlight e ordem), o Audience ("Todos" ou Teams, que só copiam quem deles está no Event) e o lugar; nunca a data, a hora nem pessoas avulsas. Tudo é copiado: editar o Item template depois não muda nenhum Event item. De um Field de cases, guarda só quais Cases vão, e o Event item recebe o conteúdo que o Inventory tiver no momento da criação. Um Item template automático cria o seu Event item sozinho em todo Event novo (ex.: "O que levar"). Um Group nasce com os Item templates da plataforma, só com os nomes e tipos dos Fields, e os ajusta como quiser.
_Avoid_: tipo de item (sugere vínculo vivo), template de evento, categoria

**Saved field** (Field salvo):
Um Field pronto de um Group, de qualquer tipo menos cases, com nome, tipo, valor e Highlight (ex.: a paleta Azul, com as fotos e as legendas; o contato da produção), que a produção insere em qualquer Event item a qualquer momento, como cópia: editar o Saved field depois não muda nenhum Event item. Um Item template pode incluí-lo, e então o Event item recebe o valor que ele tiver no momento da criação.
_Avoid_: paleta (é um Saved field de fotos), preset, valor padrão

**Item lead** (responsável pelo item):
A pessoa que cuida de um Event item, no máximo uma por item e opcional: um Owner, um Event manager ou um Viewer que seja Participant do Event, nunca um Event guest. Para o Owner, é só a marca de quem cuida; o Event manager edita os Event items de que é Item lead; o Viewer não edita: acompanha o item, lê e escreve nos Requests dele e pede mudanças pelo próprio Request, como qualquer pessoa que o item alcança. O Item lead está sempre no Audience do item. Quem cria um Event item vira o Item lead dele; depois, só os Owners o trocam ou o tiram. O Viewer que deixa de ser Participant do Event deixa de ser Item lead.
_Avoid_: responsável (sem qualificador), dono do item, Author (é quem editou por último), assignee

**Personal note** (nota individual):
O valor de uma pessoa dentro de um Field de pessoas (ex.: o localizador dela, "dirigindo"). Por padrão só ela e a produção veem; o Field pode torná-las visíveis para todos que o Event item alcança. Um nome solto também pode ter uma (ex.: "chega às 6h"), que por padrão só a produção vê; ao vincular o nome a um User, ela passa para ele, que então a vê. Se o User já tinha uma no mesmo Field, as duas ficam na dele, a dele primeiro e a do nome em outra linha (iguais, fica uma só); se juntas passam do limite de 500 caracteres, o vínculo inteiro é recusado. Se o Field deixa de mostrá-las a todos, quem perde o direito também não vê mais as antigas, nem riscadas nem num Event item removido.
_Avoid_: observação (é um Field de texto), comentário

**Request** (pedido):
O fio privado entre uma pessoa e a produção sobre um Event item, para pedir uma mudança ou tirar uma dúvida (ex.: "meu voo mudou para o das 14h", "vou direto do meu hotel"). Abre quem o item alcança e não o edita: um Viewer ou um Event guest. Cada pessoa tem um único Request por Event item. Veem o Request quem o abriu, os Owners e o Item lead do item, que escrevem nele. Está aberto ou resolvido: resolvem os Owners, o Event manager Item lead ou quem abriu (para desistir), e reabrem só os Owners, o Event manager Item lead ou quem abriu, este também ao escrever de novo. O Viewer Item lead escreve, mas não resolve nem reabre. Quem abriu continua com o Request mesmo depois que o item deixa de alcançá-lo, vendo só o nome do item, até perder o acesso ao Event. Cancelar o item resolve os Requests abertos e os deixa só para leitura, e descancelar não os reabre. O Request não é uma Change, mas a produção, ao editar qualquer Event item do Event, pode apontar Requests como o motivo das Changes daquele salvamento; esse vínculo só aparece para quem vê o Request. Uma mensagem no Request avisa os outros envolvidos na hora, fora das Notifications do Event e pelo canal que cada um escolheu: o que vem de quem abriu avisa o Item lead que resolve (Owner ou Event manager) ou, se ele não existir ou for Viewer, todos os Owners, e também o Viewer Item lead quando não foi ele quem abriu; as que chegam antes de a pessoa abrir o Request só aumentam o que ela tem para ler, sem novo aviso.
_Avoid_: comentário, Change request, ticket, sugestão, thread, fio

**Participant** (participante):
Uma pessoa que vai a um Event. Cada Event tem a sua lista de Participants, um recorte de quem é do Group (ex.: 20 dos 30 integrantes do Vocal Livre vão a Manaus). A lista nasce como cópia de todos os Group members (Owners e Viewers) ou, se a produção preferir, de um ou mais Teams (ex.: só a Banda, para um ensaio da Banda), e a produção ajusta quem vai; de Teams sem ninguém, nasce vazia; quem entra no Group depois não vira Participant de Events já criados sem ser adicionado. Vale para o Event inteiro: quem vai só em parte (ex.: só na volta) é Participant, e o recorte fica nos Audiences. Ser Participant independe do papel: um Owner que não vai continua editando o Event. Todo Group member vê a lista de Participants de qualquer Event do Group, vá ou não. Quem sai ou é removido do Group, Viewer ou Owner, deixa de ser Participant dos Events que ainda não acabaram, mesmo Cancelled, e continua nos Finished events. Quem deixa de ser Participant sai dos Audiences (cada Event item que o tinha entre os escolhidos, mesmo Cancelled, ganha a própria Change do Audience, que só a produção vê), mas continua nos Fields de pessoas marcado como fora do Event, até a produção reorganizá-los.
_Avoid_: convidado, integrante (do Event), Attendee

**Audience** (público):
Quem um Event item alcança, sempre dentro dos Participants e Event guests do Event. Ou é "Todos", que acompanha a lista de Participants (quem entra no Event passa a ser alcançado) e nunca inclui Event guests, ou é uma lista de pessoas escolhidas, montada com Teams, Participants avulsos e Event guests, que não muda sozinha. Escolher ninguém é recusado (400), mas a lista fica vazia quando o último escolhido sai dos Participants: ela nunca volta para "Todos" sozinha, e só a produção vê o item (e quem está num Field de pessoas dele), até um Owner escolher de novo pessoas ou "Todos". Quem aparece num Field de pessoas do Event item também está no Audience dele, enquanto estiver no Field (vale para Participants e Event guests; quem está marcado como fora do Event não conta), e o Item lead também, enquanto o for. Uma pessoa só vê os Event items cujo Audience a inclui.
Não é a plateia de uma apresentação.
_Avoid_: quem, destinatários, participantes (do item), plateia

**Highlight** (destaque):
A marca num Field ou num Event item que o leva para o Summary. O Highlight do Event item serve ao item sem Fields (ou sem nada a destacar neles); o do Field e o do item são independentes. Independe da hora do Event item.
_Avoid_: favorito, fixado, importante

**Summary** (resumo):
A visão rápida de um Event para uma pessoa: um cartão por Event item que esteja em Highlight ou tenha algum Field com Highlight, com o cabeçalho do item (nome, dia, hora e lugar) e só os Fields em Highlight (um item em Highlight sem Field em Highlight mostra só o cabeçalho), primeiro os da General info e depois os da Timeline, na mesma ordem.
_Avoid_: dashboard, visão geral

**Schedule** (programação):
A programação de um Event como uma pessoa a vê: a General info e a Timeline, só com os Event items que ela vê. Não guarda nada: é sempre montada a partir dos Event items do Event.
_Avoid_: agenda, cronograma, roteiro, itinerário

**Timeline** (linha do tempo):
Os Event items com data de um Event, dia a dia, como a pessoa os vê: em cada dia, primeiro os sem hora, na ordem da produção, e depois os com hora, pela hora. Mostra os dias que têm itens, mesmo fora do período do Event. Um dia da Timeline não é um conceito à parte: não tem título nem estado próprio.
_Avoid_: ordem do dia, cronograma, roteiro

**General info** (informações gerais):
Os Event items sem data de um Event, que valem para ele inteiro (ex.: "Figurino", "O que levar", "Contatos"), na ordem da produção, como a pessoa os vê.
_Avoid_: orientações, avisos, observações

**Change** (alteração):
Um passo registrado num Event ou Event item: quem mudou, quando, o antes e o depois (ex.: "Bruno mudou a hora da Passagem de som de 15h para 16h"). Mudar a ordem dos Fields ou das fotos, o Highlight (de um Field ou de um Event item) ou o Item lead também é uma Change, mas só a produção a vê. Um Field que já nasce em Highlight não muda o Highlight: a criação é uma Change só, que quem o item alcança vê, com o Highlight no depois.
_Avoid_: edição, log, auditoria

**Change log** (histórico de alterações):
As Changes de um Event, enquanto ele existir. A produção vê todas; cada outra pessoa vê só as dos Event items que a alcançavam no momento daquela Change, antes ou depois dela, e as de Personal notes conforme a visibilidade delas. As Changes de quem entra ou sai das listas de Participants e Event guests só a produção vê.
_Avoid_: auditoria, Timeline (é a programação), histórico de email

**Last seen** (visto até):
Até onde uma pessoa já viu as Changes de um Event, marcado quando ela abre o Event. Para ela, o que mudou depois aparece no card: o valor que ela viu por último riscado ao lado do atual (só a diferença líquida, nunca os passos intermediários), o Event item que passou a alcançá-la como novo e o que deixou de alcançá-la como removido, só com o que ela já via, até ela abrir o Event de novo. O removido (o fantasma) é o item como estava no Last seen dela: nada do que mudou depois aparece nele, nem o que mudou antes de ela perder o item. Ele não entra no Summary. Quem sai dos Participants vê como removidos todos os itens que via, e quem entra os vê todos como novos. Quem ainda não abriu o Event não vê nada riscado, novo nem removido; quem mudou de papel no Group depois do próprio Last seen (virou Owner ou deixou de ser), ou saiu do Group e voltou, também não, até abrir o Event de novo. Onde e quando do Event aparecem riscados do mesmo jeito no cabeçalho, para todos que veem o Event, mesmo em Draft. Quem fez a mudança também a vê riscada, até abrir o Event de novo. Para quem não é da produção, o Event item que estava em Draft, ou num Event em Draft, nunca aparece riscado, só como novo ao ser publicado, mesmo que mude depois; a produção, que já vê o Draft, vê riscado também o que muda nele, inclusive a passagem de Draft a publicado, e o Draft criado desde então como novo e o apagado como removido.
_Avoid_: lido, notificado, visualizado

**Notification** (notificação):
O aviso a uma pessoa de que um Event publicado mudou para ela. A primeira edição publicada abre uma janela de 10 minutos no Event, que não se estende, e tudo o que muda até ela fechar entra junto; um Owner pode fechá-la na hora ("notificar agora"), com um recado que acompanha a Notification de quem ela já alcança. Ao fechar, cada pessoa recebe só o que entrou no Change log que ela vê, pela diferença líquida da janela (mudar e desfazer não avisa): uma Notification por Event item se mudaram até 3 que a alcançam, ou uma só para todos se mudaram mais. Draft e as Changes que só a produção vê nunca notificam, e quem fez a mudança não é avisado dela. Chega pelo canal que o User escolheu, que vale para todos os Groups: push, email ou os dois. Quem não escolheu, ou escolheu push e não tem aparelho que o receba, recebe por email; ninguém desliga as Notifications.
_Avoid_: alerta, aviso de mudança, email de alteração, resumo (Summary é a visão rápida do Event)

## Pessoas

**User** (usuário):
Uma pessoa com login na plataforma, única por email e independente de quantos Groups ela participa. Tem sempre um telefone, que é só contato (ex.: abrir o WhatsApp dela), não identifica nem serve para login. Os Group members veem o telefone uns dos outros; Event guests e Event managers só trocam telefone com a produção (os Owners e os Event managers daquele Event). Nasce pelas mãos do Super admin ou implicitamente quando um Owner adiciona como Group member ou Event guest um email que ainda não tem User; não há cadastro aberto.
_Avoid_: conta, cliente, admin

**Pending user** (usuário pendente):
Um User que ainda não aceitou o Activation link e por isso não consegue fazer login. Aceitar é entrar pela primeira vez, definindo uma senha ou com uma conta Google ou Apple, sempre com o email do User: uma conta de outro email é recusada, e quem quiser usá-la pede à produção um convite para esse email. Só ele aceita o próprio link: quando uma senha é definida, ele é avisado por email e, se não foi ele, recupera o acesso pelo email.
_Avoid_: usuário inativo, desativado, convidado

**Activation link** (link de ativação):
Link de uso único pelo qual um Pending user entra pela primeira vez (definindo uma senha ou com Google ou Apple) e passa a poder fazer login. A plataforma o envia por email à pessoa quando cria o User e a cada novo link, e quem criou ou pediu o novo link também o recebe, para repassar por outro meio (ex.: WhatsApp). O link leva, só para a tela de ativação exibir, o nome de quem convidou (o Author de quem criou o User ou pediu o novo link), o do Group (quando vem de adicionar a pessoa a ele) e o do Pending user; quem se cadastra é decidido pelo link, não por esses nomes.
_Avoid_: convite, link de setup, senha inicial

**Deactivated user** (usuário desativado):
Um User retirado da plataforma: não faz mais login, mas continua existindo, e tudo o que ele criou ou editou permanece intacto e atribuído a ele. Um User nunca é apagado.
_Avoid_: usuário excluído, deletado, removido

**Author** (autor):
O User que criou ou editou por último um registro. Escritas que não partem de um User (scripts da plataforma, processos automáticos) não têm Author.
_Avoid_: dono do registro, owner (Owner é papel), responsável

**Super admin**:
O papel de plataforma com acesso total a todos os Groups e o único que cria Groups e que dá, tira ou rebaixa o papel de Owner. Concedido só pela configuração da plataforma, nunca pela API. Nunca é Group member: o acesso dele vem do papel, não de vínculos.
_Avoid_: root, admin geral

**Group member** (membro do grupo):
O vínculo entre um User e um Group, com um papel: Owner ou Viewer. Um User pode ser Group member de vários Groups (ex.: uma produtora que atende vários grupos).
_Avoid_: integrante (quando se refere ao vínculo), colaborador

**Roster** (quadro do grupo):
Os Group members de um Group vistos juntos, a partir do Group: quem está nele e com que papel. É o avesso da Membership, que olha os vínculos a partir de um User. No Roster valem as regras do conjunto: cada pessoa aparece uma vez só, e um Group que já teve Owner nunca fica sem nenhum.
_Avoid_: lista de membros, elenco, equipe (Team é outra coisa)

**Team** (equipe):
Um conjunto de Group members com nome, mantido pelos Owners do Group (ex.: Cantores, Banda, Técnica, Produção; Técnica, quem cuida de som e luz, é outro Team, não a Produção). O Team Produção é só um Team, e quem está nele pode ser Viewer; não se confunde com "a produção", quem edita (Owners e Event managers). A lista de Teams é plana, e uma pessoa pode estar em vários Teams ou em nenhum, independente do papel. Escolher um Team num Audience só copia quem está nele naquele momento: mudar o Team depois não muda nenhum Audience. Um Team só dá permissão quando é um Technical team.
_Avoid_: naipe, Section, agrupamento, Grouping, subgrupo

**Technical team** (equipe técnica):
Um Team que os Owners marcaram como quem cuida do Inventory (ex.: o Team Técnica do Vocal Livre). Um Group pode ter vários ou nenhum; o que vale é a marca, não o nome. Quem está nele vê as especificações e decide as Proposals; quem, além disso, é Owner edita direto. Sem nenhum Owner num Technical team, não há Proposal e os Owners editam direto.
_Avoid_: Técnica (é o nome de um Team), papel técnico, admin do inventário

**Owner**:
Group member que responde pelo Group: edita o Group, os Events e os Event items, e adiciona e remove Viewers, Event managers e Event guests. É a produção. Todos os Owners de um Group são iguais (menos no Inventory e nos cases, em que quem não é de um Technical team faz uma Proposal): nenhum adiciona, remove ou rebaixa outro Owner, o que só o Super admin faz. Um Owner pode sair ou se rebaixar a Viewer, menos o último. Um Group pode nascer sem Owner, até o Super admin definir o primeiro; depois disso, nunca mais fica sem.
_Avoid_: dono (sem qualificador), admin do grupo, produtor, Primary owner (não há hierarquia entre Owners)

**Viewer**:
Group member que só consulta: vê todos os Events do Group que não são Archived events, cada um filtrado pelos Audiences. De um Event de que não é Participant, vê só que ele existe (onde e quando), já que nenhum Audience o alcança. Não sai do Group por conta própria: só um Owner o remove. Quem é removido sai dos Teams, deixa de ser Participant dos Events que ainda não acabaram e de ser Item lead, mas o nome continua nos Fields de pessoas, marcado como fora do Event, e nos Finished events.
_Avoid_: leitor, participante, convidado

**Event manager**:
O vínculo entre um User e um único Event, para quem ajuda a montá-lo sem ser Owner (ex.: um produtor local de Manaus que cuida dos traslados). Cria Event items e edita só aqueles de que é Item lead; dos outros, vê os publicados, independente do Audience, sem editar. Usa os Item templates e Saved fields do Group, que só os Owners mantêm. Não é Group member. Vale da hora em que um Owner o adiciona até o fim do Event, mais 7 dias só de consulta, sem editar; depois perde o acesso àquele Event. Não sai por conta própria: só um Owner o remove antes. Removido antes da hora, deixa de ser Item lead; expirado, o nome continua onde estava.
_Avoid_: Manager (sem qualificador), organizador, gerente, editor

**Event guest** (convidado do evento):
O vínculo entre um User e um único Event, para quem vai junto sem ser do Group (ex.: um baixista convidado para os shows de Manaus). Só vê os Event items cujo Audience o inclui, escolhido pelo nome ou escalado num Field de pessoas: o "Todos" não o alcança, e ele não vê nada mais do Group. Não é Group member nem Participant. Os Group members veem quem são os Event guests de cada Event, à parte da lista de Participants; o Event guest não vê essas listas. Só os Owners adicionam e removem Event guests; ele não sai por conta própria. Como o Event manager, vale até o fim do Event, mais 7 dias só de consulta, e então perde o acesso. Quem é removido perde o acesso na hora e sai dos Audiences, mas, como o Participant que sai, continua nos Fields de pessoas marcado como fora do Event até a produção reorganizá-los. Se virar presença fixa, entra no Group como Viewer, o que não muda os Events em que já é Event guest: só vira Participant deles se um Owner trocar um vínculo pelo outro, já que ninguém é Participant e Event guest do mesmo Event.
_Avoid_: Guest (sem qualificador, era o convidado de RSVP), músico convidado, extra, Viewer temporário

**Guest access link** (link de acesso do convidado):
Link pessoal pelo qual um Event guest entra na plataforma sem senha, já como o User dele, vendo só aquele Event. Só os Owners o geram; a plataforma o envia por email ao Event guest a cada link novo, e o Owner também o recebe, para repassar por outro meio. Vale enquanto o vínculo do Event guest valer (até 7 dias depois do fim do Event), e os Owners podem revogá-lo e gerar outro. Quem quiser continuar define uma senha ou entra com Google ou Apple, como qualquer Pending user.
_Avoid_: link mágico, convite, link público, Activation link (esse é a primeira entrada de um Pending user)

**Membership** (vínculo):
Os vínculos de quem está fazendo a requisição, vistos a partir dele: o papel no Group, por Event se é Participant dele, e os Events de que é Event manager ou Event guest. O Super admin não tem Membership.
_Avoid_: viewer (Viewer é um papel), papel do usuário, acesso

## Inventário

**Inventory** (inventário):
O kit de equipamentos de um Group: os seus Cases e Equipments, cadastrados uma vez e copiados para os Fields de cases dos Events. Todos os Group members o veem, mas as especificações (peso e medidas do Case; marca, modelo, consumo e voltagem do Equipment) só os Owners e quem é de um Technical team. Supõe um kit só, que atende um Event por vez: não controla estoque nem avisa se um Case está em dois Events.
_Avoid_: estoque, patrimônio, set, catálogo

**Case**:
Um volume físico do Inventory, com uma identificação única no Group (ex.: "Case 1"), modelo, medidas e o peso dele fechado. Dois cases do mesmo modelo são dois Cases. A capa de um instrumento também é um Case.
_Avoid_: caixa, mala, volume (é a contagem de Cases), hardcase e patola (são modelos)

**Equipment** (equipamento):
Um tipo de item do Inventory (ex.: "Receptor QLXD4"), cadastrado uma vez, com uma categoria opcional do Group e a quantidade em cada Case ou sem Case; o total é a soma. Um instrumento é um Equipment. Não identifica cada unidade.
_Avoid_: item (é Event item), material, unidade

**Proposal** (proposta):
Um pacote de mudanças no Inventory, nos cases de um Item template ou num Field de cases, feito por quem não pode editar direto: um Owner fora do Technical team ou, só no Event item de que é Item lead, um Event manager. Decide quem é do Technical team, Owner ou Viewer (num Event, o Viewer só se o item o alcança), no todo ou linha a linha, de uma vez só. Há no máximo uma aberta em cada lugar, e ela cai se alguém editar aquele lugar direto. Até ser aceita, só quem propôs e quem decide a veem. Avisa na hora, como o Request.
_Avoid_: Request (é o fio entre uma pessoa e a produção), aprovação, solicitação, rascunho (Draft é outra coisa)

## Emails

**Email kind** (tipo de email):
O motivo de um email para um User. Os da conta: Activation link, senha definida ou trocada ("se não foi você…") e recuperação de senha. Os de um Group: Activation link de quem um Owner adicionou ao Group, entrada num Group ou como Event manager de um User já ativo, Guest access link, Notification, aviso de mensagem de Request e aviso de Proposal. Cada pessoa recebe um só email por motivo: o Pending user adicionado ao Group recebe só o Activation link, e o Event guest só o Guest access link. Cada kind tem um texto fixo da plataforma, igual para todos os Groups; o único texto livre é o recado do Owner no "notificar agora". Ninguém recebe aviso de saída (remoção, expiração), e Deactivated users e vínculos removidos ou expirados não recebem email.
_Avoid_: template (template é a forma, kind é o motivo)

**Email log**:
O registro de cada tentativa de envio de email, com status e erro. É da plataforma, para diagnóstico: os Groups não o veem e não reenviam um email a partir dele. Quando um convite não chega, o Owner gera um link novo.
_Avoid_: histórico de email, fila

**Platform sender** (remetente da plataforma):
O endereço de envio único da plataforma, usado por todos os Groups. Nos emails de um Group, o nome exibido é o do Group seguido do da plataforma ("Vocal Livre via …"); nos da conta, só o da plataforma. A resposta por email vai ao Owner que convidou nos emails de convite e a ninguém nos demais, que levam a pessoa a responder pelo app, num Request.
_Avoid_: noreply do grupo
