# Cobertura da captura digital

Na raiz, rode `pnpm --filter frontend exec vp test run scripts/digital-capture.test.ts`.
O teste produz em memória uma sequência de Play, pausa, busca, retomada, Stop e saída.
A referência tem oito imagens e 35.280 amostras por canal em 800 ms. Os controles
removem blocos, alteram o relógio e simulam origens e encerramentos inválidos.
Nenhum teste abre uma janela, pede permissão ou grava mídia.

| Saída                         | Evidência exigida                                                                                  | Limite                                                                     |
| ----------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Windows                       | PCM da árvore exclusiva do processo e imagens da área cliente da janela desse processo             | O PID esperado vem do lançamento controlado                                |
| Navegador                     | Áudio e imagem da mesma aba sintética autorizada, com os dois IDs conferidos contra a aba esperada | Sem identificação independente das duas trilhas, a saída fica indisponível |
| Android, Android TV e Fire TV | Indisponível neste ensaio                                                                          | Faltam projeção autorizada e permissão para capturar o áudio do app        |
| Cast                          | Indisponível neste ensaio                                                                          | O remetente não observa a saída digital do receptor                        |

## Reuso do Motor

Passe a `digitalCapture(observação, ensaio)` o mesmo objeto decodificado que
o piloto #5693 entrega a `analyze`. O leitor `readManifest` valida o manifesto
v1 e o adaptador do piloto associa a cada instante os pixels em cinza de
160 × 90 ou o PCM s16le intercalado. Preserve os tempos monotônicos em ms
desde a inicialização do observador. A posição da busca é a solicitada na mídia.
Mantenha os arquivos privados e temporários. Compartilhe só o relatório.

A observação vem do controlador do ensaio. Confirme a origem sintética, a
permissão, a ausência de proteção, o isolamento e a liberação das trilhas
independentemente do manifesto. Nunca derive o PID esperado do próprio
manifesto para certificar uma execução. A reprodução offline de um arquivo
sem esses registros só permite estudar os tempos. Não há alternativa por
microfone ou área de trabalho.

A janela de cobertura inclui o início e as pausas até Stop. Aceita até
250 ms entre imagens, incluindo as bordas, e 1 ms de erro no PCM frente ao
pacote anterior e ao total de amostras desde o primeiro pacote. São tolerâncias
do ensaio do piloto. Uma lacuna torna a medição inconclusiva. Fechamento e
saída têm até 3 s após Stop. Verifique a liberação e a ausência de saída
após o fechamento. O resultado mede cobertura. Silêncio, quadros repetidos,
conteúdo da busca, qualidade física da tela e som nos alto-falantes exigem
outras provas.
