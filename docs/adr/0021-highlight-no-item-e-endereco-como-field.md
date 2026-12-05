# Highlight no Event item e endereço como Field

O lugar de um Event item tinha nome, endereço e fuso, e o Summary só levava um item se algum Field dele estivesse em Highlight. Dois problemas apareceram no editor do app: o endereço quase sempre vazio pesava como três caixas de formulário e nunca podia ir ao Summary, e um item sem Fields (a "Saída do hotel 05:30") não tinha como aparecer no Summary.

Decidimos duas coisas.

- O **Highlight** passa a ser uma marca num Field **ou** num Event item, independentes. O Event item entra no Summary se estiver em Highlight ou tiver algum Field em Highlight. O cartão sempre mostra o cabeçalho do item (nome, dia, hora e lugar) e só os Fields em Highlight.
- O **endereço sai do lugar do item** e vira um tipo de Field, o **Field de endereço** (texto livre, sem coordenadas, com a ação "Abrir no mapa" no app). O lugar do item guarda só o nome e o fuso: é onde a pessoa precisa estar na hora marcada.

## Considered Options

- **Mover o Highlight do Field para o item.** Descartado: obrigaria o cartão a mostrar todos os Fields (o do hotel ficaria enorme) e desfaria o Highlight já implementado (PROJ-200, PROJ-277), o do Saved field e o do Item template.
- **Todo o lugar (nome e endereço) como Field.** Descartado: o lugar ficaria fora do cabeçalho do cartão e da linha da Timeline, e o fuso, que ordena e exibe a hora, continuaria sendo do item.
- **Manter o endereço no lugar do item e só dar Highlight a ele.** Descartado: seria um Highlight de um terceiro tipo, e o endereço continuaria sem ordem nem nome editável.
- **Endereço como Field de texto comum.** Descartado: o app não saberia oferecer "Abrir no mapa".

## Consequences

- O contrato perde `place.address`. Uma migração cria, para cada Event item com `placeAddress`, um Field de endereço "Endereço" como o primeiro da lista, e depois remove a coluna.
- O Event item ganha o Highlight próprio, com a Change só da produção (como a do Field). O Item template o traz; o Saved field mantém o Highlight do Field.
- O Saved place continua com nome, endereço e fuso. Ao escolhê-lo, o nome e o fuso vão para o lugar do item e o endereço para um Field de endereço.
- Um Field de endereço pode ser um Field em Highlight, o que antes era impossível para o endereço.
