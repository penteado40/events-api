# Technical team: a primeira permissão por Team, com aprovação no Inventory

O Inventory guarda o kit de equipamentos de um Group, e um erro nele se repete em todos os Events seguintes. Quem entende do kit nem sempre é Owner, e um Owner nem sempre entende do kit. Até aqui nenhuma permissão dependia de Team (o Team só servia para montar Audiences), e todos os Owners podiam fazer as mesmas coisas (ADR-0017).

Decidimos que os Owners podem marcar um ou mais Teams como **Technical team**. A marca decide quem vê as especificações, quem edita direto e quem aprova. Quem edita sem ser do Technical team faz uma **Proposal**, que só vale depois de aprovada.

## Regras

- A marca é do Team, não do nome: "Técnica" é só um exemplo, e renomear o Team não muda nada. Qualquer Owner marca e desmarca.
- **Owner do Technical team** edita direto e aprova. **Viewer do Technical team** aprova ou recusa, mas não edita nem propõe.
- **Os outros Owners** propõem. O **Event manager** propõe só no Field de cases do Event item de que é Item lead.
- A regra vale no Inventory, nos cases de um Item template e no Field de cases de um Event item. Nenhum outro Field tem aprovação.
- **Sem nenhum Owner no Technical team** (ou sem Team marcado) não há aprovação: os Owners e o Event manager Item lead editam direto, para o Inventory nunca ficar travado.
- No Event, decide quem é do Technical team e o Event item alcança, mais os Owners do Technical team.
- Cases copiados de um Item template entram direto, porque aquele conjunto já passou pela mesma regra.

## Considered Options

- **Só Owners do Technical team editam, sem Proposal.** É bem menor, mas o Owner de fora dependeria de pedir a mudança por outro canal e alguém refazê-la à mão.
- **Qualquer Owner edita, e o Technical team é avisado.** Descartado: o erro só apareceria depois de já estar valendo.
- **Aprovação só no Inventory, com o Event livre.** Era a recomendação, pela agilidade perto do show. Descartado pelo Felipe: a montagem de cada show também precisa passar por quem é da técnica.
- **Um papel novo ("Técnico") ao lado de Owner e Viewer.** Descartado: o papel diz o que a pessoa faz no Group inteiro, e aqui a diferença é só no kit.

## Consequences

- Os Owners deixam de ser iguais **no Inventory e nos cases**. O ADR-0017 continua valendo para todo o resto, inclusive para quem adiciona e remove Owners.
- Um Viewer passa a decidir sobre a edição de um Owner, embora não possa fazer essa edição. É intencional: aprovar é conferir, não editar.
- A trava evita engano, não má-fé: um Owner pode se colocar no Technical team.
- As especificações são filtradas na API, inclusive no Change log e no que é riscado pelo Last seen, nunca só na tela.
- A leitura passa a depender dos Teams da pessoa, que hoje não entram na Membership.
