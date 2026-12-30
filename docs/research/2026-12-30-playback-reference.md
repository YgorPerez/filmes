# Referência audiovisual do laboratório (#5703)

Com Node 24, FFmpeg e ffprobe no PATH (verificado com 7.0.2), rode na raiz `node scripts/playback-reference.ts /tmp/playback-lab`. Use um caminho local que ainda não exista, fora do repositório. Apague essa pasta depois da análise. Para repetir a prova com limpeza automática, rode `pnpm exec vp test run scripts/playback-reference.test.ts`. Sem as duas ferramentas, só o teste da linha do tempo roda.

Cada taxa (23,976, 24, 25, 30, 50 e 60 quadros/s) tem um JSON esperado e dois MKVs com seus relatórios .mkv.json. O relógio v1 parte do primeiro quadro, em zero. Na referência sem busca nem pausa, atMs é o tempo monotônico do ensaio e coincide com mediaMs. Na leitura, ambos vêm do PTS de vídeo. A taxa de cinema usa 24000/1001 e 48 quadros em 2002 ms. As outras duram 2000 ms. Compare o conteúdo decodificado, pois o identificador do contêiner pode variar.

- FFV1 de 160 × 96 pixels. As oito faixas de 20 pixels nas linhas 0–7 e 88–95 codificam frameId a partir de zero, bit menos significativo à esquerda, branco para 1. Há barras de contraste e cor, um alvo móvel e flashes de um quadro nas linhas 64–87.
- Cada flash inicia um tom de 100 ms em PCM estéreo de 16 bits a 48 kHz. O primeiro é de 440 Hz à esquerda e o segundo de 880 Hz à direita. A legenda SRT PT-BR começa aos 250 e 1250 ms.
- O controle clean deve passar. No impaired, os quadros 8 a 11 repetem o 7, falta o tom direito e as duas legendas atrasam 150 ms. A verificação deve acusar imagem, áudio e legendas, mantendo a cobertura e os PTS de vídeo.

A comparação exige pixels e amostras idênticos e a mesma legenda com seus tempos. O limite de erro do PTS de vídeo é 0,501 ms pela quantização do MKV em milissegundos e pela aritmética de ponto flutuante. Confira coverage antes de interpretar o resultado. Falha de leitura ou cobertura incompleta de quadros ou amostras deixa a prova inconclusiva. A verificação serve apenas para os arquivos locais gerados aqui. Não mede o relógio de saída de áudio, a apresentação pelo player, a tela física, o alto-falante nem a qualidade de uma transcodificação.
