# Cenas naturais do laboratório

Com Node 24 e FFmpeg 7.0.2 no PATH, aponte `LAB` para a raiz compartilhada da biblioteca. Rode a aquisição uma vez por máquina, fora dos testes, quando ainda não existir a pasta `scenes`. Ela confere os originais e só instala o conjunto completo depois de conferir os quatro arquivos. Outra versão do multiplexador pode produzir bytes diferentes e falhar na conferência.

```sh
node scripts/lab-scenes/acquire.ts "$LAB"
```

Para conferir tudo sem rede, rode `node scripts/lab-scenes/index.ts "$LAB"`. Acrescente os IDs desejados para conferir só uma seleção, por exemplo `motion speech`. A saída JSON traz os caminhos relativos à raiz, os tamanhos, os SHA-256 e os créditos. O teste `pnpm exec vp test run scripts/lab-scenes/index.test.ts` usa três bytes locais e dispensa a biblioteca.

## Origem e reprodução

Preserve os créditos do manifesto ao distribuir as cenas para estudo técnico. As [diretrizes da NASA](https://www.nasa.gov/nasa-brand-center/images-and-media/) permitem uso informativo com reconhecimento da fonte. Não sugira endosso. Os registros abaixo identificam as missões da NASA e não indicam direitos de terceiros.

Os vídeos vêm do [arquivo de observações da ISS](https://eol.jsc.nasa.gov/BeyondThePhotography/CrewEarthObservationsVideos/). Cada MP4 copia 96 quadros H.264 a 12 fps sem áudio nem cartelas. Intervalos a partir de zero, com fim exclusivo.

| ID | Crédito | Quadros |
| --- | --- | --- |
| motion | NASA, Expedição 29, USnight_iss_20111018, passagem sobre cidades | [225, 321) |
| dark | NASA, Expedição 29, USnight_iss_20111018, nuvens à noite | [75, 171) |
| gradient | NASA, Expedição 28, aurora_iss_20110911, brilho da aurora no horizonte | [150, 246) |

`speech` preserva o MP3 integral da [fala de Neil Armstrong na Apollo 11](https://www.nasa.gov/audio-and-ringtones/), NASA, 497 pacotes. É uma faixa de voz avulsa.

Na reprodução com FFmpeg 7.0.2 os quatro arquivos somaram 8.278.809 bytes. Para conferir os quadros, compare a saída de cada par, usando o original indicado em `source` e os limites da tabela.

```sh
ffmpeg -v error -i "$ORIGINAL" -vf "trim=start_frame=$START:end_frame=$END" -f hash -
ffmpeg -v error -i "$LAB/scenes/$ID.mp4" -f hash -
```
