# Qualidade da imagem digital no laboratório de reprodução

Na raiz, rode `pnpm exec vp test run scripts/playback-image-quality.test.ts`. Para inspecionar o relatório limpo no Node 24, rode

```sh
node --input-type=module <<'JS'
import { imageQualityReference, imageQualityReport } from './scripts/playback-image-quality.ts'
const picture = imageQualityReference()
console.log(JSON.stringify(imageQualityReport({
  colorSpace: 'srgb',
  encoded: {width: 128, height: 80},
  frames: [{atMs: 0, mediaMs: 0, frameId: 0, picture}]
}), null, 2))
JS
```

Use uma entrada para cada observação esperada. O relógio monotônico começa em zero no início do ensaio. `atMs` cresce entre observações. `mediaMs` e `frameId` identificam a posição e o quadro da referência. Omita `picture` se a amostra faltar. O analisador não adivinha lacunas entre entradas. Uma violação medida prevalece sobre lacunas, que continuam na cobertura. Sem violação, cobertura parcial ou vazia deixa o resultado inconclusivo.

A referência é uma cartela de 128 × 80 em RGB de 8 bits, sRGB de faixa completa, sem alfa nem preenchimento entre linhas. A dimensão codificada é metadado informado pelo ensaio. A largura e a altura observadas vêm do raster. O detalhe vem do maior salto de intensidade por linha na borda central, medido na grade da referência. O relatório descarta os pixels.

Os limites em `tolerance` valem para os controles sintéticos. A amostragem pelo centro do pixel admite um pixel de erro nas marcas. A perda da faixa branca indica possível recorte ou ocultação. A distância entre marcas mede escala e o centro mede deslocamento. Um quadro preto interrompe a análise. Se as marcas ou as margens falharem, as regiões internas ficam sem medição.

Na rampa, conte pares iguais e pixels nos extremos. No cinza, compare os saltos na grade de oito pixels com o interior dos blocos. Na amostra colorida, compare as médias de cada canal. Os controles testam uma cópia limpa, um desvio pequeno tolerado e alterações isoladas e combinadas. Não há estimativa de taxa de falsos positivos para vídeos naturais. A grade não cobre outros tamanhos de bloco. Esses indícios digitais não identificam a causa, o codec nem o comportamento físico do painel. HDR e outros espaços de cor permanecem sem suporte.
