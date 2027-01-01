# Fala na saída isolada (#6263)

Na raiz, `pnpm exec vp test run scripts/playback-speech.test.ts` verifica os veredictos com dados inventados. Para medir áudio, use o laboratório autorizado do #5699 e #5726 com Node 24, Chromium headless do Playwright, Python com faster-whisper 1.2.1 e o cache local do modelo multilíngue base. Sem o modelo, o resultado fica inconclusivo.

## Repetir no Windows

1. Abra um contexto descartável, sem gravação, trace, cache persistente ou rede externa. Use `--mute-audio` desde o lançamento. Nunca conecte o teste a uma instância compartilhada. Prepare um elemento novo, pausado, com a fonte autorizada em memória já carregada. Preserve a seleção original do player e prossiga sem PT-BR. Se a seleção só oferecer dublagem, pare.
2. Anote os idiomas anunciados em ordem, o original pedido (código do Whisper, como `en`), o índice ativo a partir de zero se observável e o avanço do contador de bytes de áudio. Use `null` para desconhecido. Atribua números locais à rota e ao arquivo. Acompanhe as trocas durante toda a janela, inclusive dentro de um manifesto. Quando perder a continuidade, troque o número ou marque desconhecido. A URL do elemento sozinha não prova identidade.
3. Na mesma rota, espere o seek terminar. Em E05 tente uma janela de 29 s aos 600 s, quando disponível. Use o trecho abaixo no executor do laboratório com `video` como Locator e `observations()` lendo os campos acima. O elemento precisa alimentar o Web Audio. O ganho final fica em zero. Registre apenas o código de falha quando a coleta falhar.

```ts
import { isolatedOutput } from './scripts/playback-output.ts'
import { offlineWhisper, verifySpeech } from './scripts/playback-speech.ts'

const window = await video.evaluate(isolatedOutput, 29)
if ('reason' in window) console.error(window.reason)
const trial = {
  ...observations(),
  startMs: 'startMs' in window ? window.startMs : 600000,
  pcm: 'pcm' in window ? Int16Array.from(window.pcm) : null,
}
const report = await verifySpeech(
  trial,
  offlineWhisper(python, cache),
  originalOnly,
)
```

4. O laboratório chama `originalOnly` só após resultado inconclusivo. No controle de E05, confirme antes do Play que a segunda faixa é a original autorizada. Use FFmpeg com `-ss 600 -i pipe:0 -t 29 -map 0:a:1 -vn -sn -dn -c:a pcm_s16le -f wav pipe:1`, com entrada local adequada à busca. Se o contêiner exigir acesso aleatório, posicione a busca depois da entrada. Passe o WAV em memória a outro elemento, com nova rota, índice 0 e apenas inglês anunciado. Meça a saída desse elemento como acima e devolva o registro do controle. Sem prova de identidade binária, use arquivo desconhecido. Feche o contexto e descarte as amostras. Guarde apenas o relatório.
5. O reconhecedor recebe PCM mono a 16 kHz, sem idioma sugerido. O critério local exige dois segmentos válidos, pelo menos 3 s no total e probabilidade de idioma de 0,90 ou mais. É um limiar de triagem sem calibração por dispositivo. Uma divergência indica idioma diferente na janela. Nem o índice ativo nem a identidade da voz decorrem do idioma. Não use a rodada instrumentada para comparar desempenho.

## Evidência

- **E05, relato do laboratório Windows ligado ao #5353.** Na rota natural o Chrome não identificou a faixa ativa. Houve decodificação. A janela HLS de 0 a 34 s teve fala insuficiente. Resultado inconclusivo.
- **Metadados e controle separado do E05.** Duas faixas, codec da primeira desconhecido e segunda AAC em inglês. No controle isolado da segunda faixa, de 600 a 629 s, o Whisper base identificou inglês com 0,972 em três segmentos e 5,5 s após VAD. Sem prova de identidade binária com a rota natural. Essa medição foi comunicada pelo laboratório e não foi repetida neste ramo.
- **Controle sintético deste ramo.** No Chromium headless 159.0.8154.6, 19 s de voz sintética em inglês do Windows passaram pelo elemento, pelo Web Audio e pelo reconhecedor local. Quatro segmentos, 17,24 s e probabilidade 0,99977. Sem legendas. Nenhum arquivo de mídia gravado.
