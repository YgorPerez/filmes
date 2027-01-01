# Fala na saída isolada (#6263)

Na raiz, `pnpm exec vp test run scripts/playback-speech.test.ts` verifica os veredictos com dados inventados. Para medir áudio, use o laboratório autorizado do #5699 e #5726 com Node 24, Chromium headless do Playwright, a CLI nativa do laboratório e os dois modelos locais. Sem o executável ou qualquer modelo, o resultado fica inconclusivo.

## Preparar a CLI offline (#6290)

Use CMake, compilador C++17 e uma cópia local do whisper.cpp v1.8.2. Na raiz, substitua os caminhos absolutos abaixo pelos do laboratório. Mantenha o build e os modelos fora do repositório.

```sh
cmake -S scripts -B /lab/build -DWHISPER_SOURCE=/lab/whisper.cpp -DCMAKE_BUILD_TYPE=Release
cmake --build /lab/build --config Release --target playback-speech
```

Passe os caminhos locais completos em `executable` (o binário `playback-speech`, no Visual Studio em `Release/playback-speech.exe`), `model` (`ggml-base.bin` multilíngue) e `vadModel` (`ggml-silero-v5.1.2.bin`). O programa lê até 30 s de PCM mono s16le a 16 kHz pela entrada padrão. Só devolve código do idioma, probabilidade, número de segmentos e duração em ms. O código 2 indica entrada inválida, 3 falha no modelo multilíngue, 4 falha na detecção de voz ou no reconhecimento e 5 falha na confirmação do idioma.

A CLI usa a API do whisper.cpp para exigir, em cada segmento, probabilidade de ausência de fala abaixo de 0,4 e média do logaritmo das probabilidades dos tokens acima de −1. Antes do reconhecimento, junta em memória os intervalos de voz do Silero, sem margens, pausas ou sobreposição. Limita cada segmento ao áudio restante nessa linha do tempo compactada. Sem segmentos válidos, devolve `und 0 0 0`. Os valores de confiança de implementações diferentes não são diretamente comparáveis.

Para conferir o binário real sem navegador, use a amostra pública do mesmo checkout. No Windows, use o executável da configuração Release e caminhos de modelos com acentos. O programa de verificação termina com código zero quando passam os controles de fala, pausa longa, silêncio, entrada inválida e modelos ausentes. Nas falhas da CLI, confere os códigos e exige que as duas saídas fiquem vazias.

```sh
node scripts/check-playback-speech.ts /lab/build/playback-speech /lab/ggml-base.bin /lab/ggml-silero-v5.1.2.bin /lab/whisper.cpp
```

## Repetir no Windows

1. O executor abre um Chromium headless novo com `--mute-audio`, contexto offline e requisições bloqueadas. Para usar outro executável headless local, defina `LAB_HEADLESS`. Nunca conecte o teste a uma instância compartilhada. Prepare um elemento novo, pausado, com a fonte autorizada em memória já carregada. Preserve a seleção original do player e prossiga sem PT-BR. Se a seleção só oferecer dublagem, pare.
2. Anote os idiomas anunciados em ordem, o original pedido (código do Whisper, como `en`), o índice ativo a partir de zero se observável e o avanço do contador de bytes de áudio. Use `null` para desconhecido. Use inteiros seguros não negativos para rota, arquivo e revisão. Informe o pedido e os idiomas anunciados em `intent` antes da preparação. Na tentativa natural, sem esse pedido ou se a rota, o arquivo ou o idioma original do registro divergirem dele, o executor recusa a captura com `binding-failed`. Se a preparação falhar ou o elemento ou registro faltar, o relatório preserva esses dados e registra a etapa que falhou. O controle continua separado. Acompanhe as trocas durante toda a janela, inclusive dentro de um manifesto. Quando perder a continuidade, troque o número ou marque desconhecido. A URL do elemento sozinha não prova identidade.
3. Na mesma rota, espere o seek terminar. Em E05 tente uma janela de 29 s aos 600 s, quando disponível. No executor isolado, crie o registro no evento de abertura do player. Vincule os eventos de rota, arquivo e decodificador ao mesmo elemento. Atualize `effective` e `decodedBytes` nesse registro. Incremente `revision` a cada troca, mesmo que o player volte ao arquivo anterior. Em outra abertura crie outro registro. Cada registro vale para uma coleta. A função `prepare` roda dentro da página em branco, sem acesso a variáveis externas. Ela recebe uma string local com os dados do ensaio. Monte nela o player autorizado e espere o carregamento e o seek. Deixe exatamente um elemento de mídia. O executor ignora o retorno da preparação, obtém o elemento e executa a captura.

```ts
import { verifySpeech } from './scripts/playback-speech.ts'

// No player de teste, ao abrir a fonte autorizada
video.labPlayback = {
  element: video,
  role: 'primary',
  revision: 0,
  advertised,
  requested,
  effective,
  decodedBytes: null,
}

// No executor, depois do seek

const report = await verifySpeech(
  { input, prepare, seconds: 29, intent: { requested, advertised } },
  { executable, model, vadModel },
  originalOnly,
)
```

4. O laboratório chama `originalOnly` só após resultado inconclusivo e com idioma original válido no pedido principal. O idioma anunciado e o pedido do controle precisam coincidir com esse original. No controle de E05, confirme antes do Play que a segunda faixa é a original autorizada. Use FFmpeg com `-ss 600 -i pipe:0 -t 29 -map 0:a:1 -vn -sn -dn -c:a pcm_s16le -f wav pipe:1`, com entrada local adequada à busca. Se o contêiner exigir acesso aleatório, posicione a busca depois da entrada. Passe o WAV em memória a outro elemento, com nova rota, índice 0 e apenas inglês anunciado. Devolva outro ensaio com `seconds`, `input` e `prepare`. Use `role: 'control'` no registro dele. A rota precisa diferir tanto da pedida quanto da efetiva da tentativa natural. Sem prova de identidade binária, use arquivo desconhecido. Feche o contexto e descarte as amostras. Guarde apenas o relatório.
5. O reconhecedor recebe PCM mono a 16 kHz, sem idioma sugerido. O critério local exige dois segmentos válidos, pelo menos 3 s no total e probabilidade de idioma de 0,90 ou mais. É um limiar de triagem sem calibração por dispositivo. Uma divergência indica idioma diferente na janela. Nem o índice ativo nem a identidade da voz decorrem do idioma. Não use a rodada instrumentada para comparar desempenho.

## Limite de confiança

`simulateSpeech` aceita avaliador e reconhecedor de teste. A saída sempre leva `source: 'synthetic'`, mesmo quando a fixture copia o identificador novo para um PCM antigo. `verifySpeech` recusa avaliadores e elementos externos. Só o executor cria a página, chama a captura e passa as amostras ao reconhecedor offline. `source: 'chromium'` identifica onde se mediu a saída. Uma fonte sintética reproduzida ali continua sendo um controle sintético.

Confie apenas em preparação e player locais revisados, na origem da mídia, nos registros de troca, no processo Node, no navegador e na CLI e nos modelos locais do laboratório. O identificador correlaciona uma janela com uma execução. Ele não autentica a mídia nem protege contra adulteração do processo ou do código da página. O ensaio exige a mesma rota disponível offline. Uma conversão ou um recorte independente entra como controle.

## Evidência

- **E05, relato do laboratório Windows ligado ao #5353.** Na rota natural o Chrome não identificou a faixa ativa. Houve decodificação. A janela HLS de 0 a 34 s teve fala insuficiente. Resultado inconclusivo.
- **Metadados e controle separado do E05.** Duas faixas, codec da primeira desconhecido e segunda AAC em inglês. No controle isolado da segunda faixa, de 600 a 629 s, o Whisper base identificou inglês com 0,972 em três segmentos e 5,5 s após VAD. Sem prova de identidade binária com a rota natural. Essa medição foi comunicada pelo laboratório e não foi repetida neste ramo.
- **Controle sintético anterior (#6263).** No Chromium headless 159.0.8154.6, 18 s de voz sintética em inglês do Windows passaram pelo elemento, pelo Web Audio e pelo reconhecedor local. Quatro segmentos, 16,24 s e probabilidade 0,99970. Sem legendas. Nenhum arquivo de mídia gravado.
- **Controle da CLI nativa (#6290).** No Linux, o Chromium headless mudo reproduziu em memória a amostra pública `samples/jfk.wav` do whisper.cpp v1.8.2. Com 10 s de captura, idioma anunciado `pt` e original pedido `en`, a CLI identificou `en` com probabilidade 0,9807, dois segmentos e 6,58 s. No controle direto da CLI com dois trechos de 1 s separados por 5 s de silêncio, a duração de fala caiu de 6,71 s para 1,30 s ao excluir as pausas. Essas provas não medem o E05.

## Recorte local autorizado (#6264)

Por padrão, descarte todas as amostras. Só no laboratório isolado, se houver autorização para guardar um intervalo necessário à investigação, passe a `verifySpeech` um quarto argumento como `{ authorized: true, role: 'control', offsetMs: 2000, durationMs: 3000 }`. Escolha uma única tentativa (`primary` ou `control`) e conte os milissegundos a partir do início da janela medida. Só uma divergência ou um resultado inconclusivo com amostras vinculadas à tentativa pode gerar o recorte.

Use uma conta com pasta pessoal local, privada e fora de sincronização e backup. O PCM mono de 16 kHz e 16 bits fica em `~/.finder-lab-clips`. Nunca anexe nem envie o arquivo. Quando resolver o caso, execute `node scripts/playback-clips.ts <nome-do-arquivo.pcm>` para cada recorte dele, sem o caminho. Confira a exclusão.

A gravação exige limpeza independente. Sem confirmação, o ensaio continua em memória. O executor só consulta o agendador. Não instala tarefas ou serviços nem muda permissões. Em ambas as plataformas, mantenha uma cópia idêntica de `scripts/playback-clips.ts` em `~/.local/lib/finder/playback-clips.ts`, fora das lanes. Reinicie o processo de limpeza quando atualizar a cópia.

Antes de cada gravação, o laboratório cria um arquivo vazio privado de nome aleatório na pasta dos recortes. O processo independente precisa removê-lo e confirmar a exclusão em até 15 segundos com a versão do código carregada na partida. Sem essa confirmação, descarte o áudio. O comando `node scripts/playback-clips.ts --check` executa a mesma prova sem mídia. A prova verifica a capacidade atual de excluir arquivos. Se as permissões ou o serviço mudarem depois, a limpeza depende da restauração do acesso.

### Windows

Na conta local autorizada do laboratório, use o Agendador de Tarefas e uma pasta já protegida. O contrato de verificação exige os seguintes ajustes.

- Crie `%USERPROFILE%\.finder-lab-clips` em NTFS local fixo, sem EFS, links, junções ou sincronização. A conta precisa ser dona. Desative a herança da pasta, remova acessos de terceiros e confira o controle total da conta nesta pasta, subpastas e arquivos. Só são aceitas permissões de concessão para a própria conta, SYSTEM e Administradores. Evite conceder acessos adicionais.
- A tarefa oculta `\FinderClipCleanup` usa a mesma conta, sem privilégios elevados, com [S4U](https://learn.microsoft.com/en-us/windows/win32/taskschd/principal-logontype) para executar sem login e sem armazenar senha. Se a política da máquina impedir essa configuração, mantenha o ensaio em memória.
- Use uma única ação. O executável é o caminho absoluto de `node.exe` do ensaio. Para os argumentos, expanda os dois caminhos abaixo para valores absolutos e preserve as aspas.

```text
"C:\Users\Lab\.local\lib\finder\playback-clips.ts" --watch "C:\Users\Lab"
```

- Configure um único disparador diário habilitado, a cada dia, sem data de término. Repita a cada minuto por um dia, sem parar ao final do período. Habilite a execução após um início perdido e ignore novas instâncias enquanto uma estiver rodando. Desative o limite de duração e as restrições de bateria, rede e ociosidade.
- Inicie a tarefa. Na raiz do projeto rode `node scripts/playback-clips.ts --check` com a conta do ensaio. O código de saída zero confirma a cópia, a pasta, a configuração, o estado em execução e o próximo disparo em até dois minutos. Repita depois de reiniciar a máquina. A consulta usa Windows PowerShell em segundo plano e não cria recortes. Uma falha, inclusive por ACL, PowerShell bloqueado ou prazo da consulta, impede a gravação. A verificação vale para aquele instante. Mantenha a tarefa habilitada enquanto houver recortes.

### Linux

Na conta autorizada, use o mesmo Node do ensaio para obter a definição completa da unidade de usuário.

```sh
node scripts/playback-clips.ts --print-unit
```

O comando imprime o modelo e não altera o sistema. Instale a saída exata, inclusive a quebra de linha final, como arquivo regular em `~/.config/systemd/user/finder-clip-cleanup.service`. O executor compara o arquivo byte a byte com esse mesmo modelo. Qualquer alteração, inclusive condições, diretivas duplicadas, comentários e espaços adicionais, impede a gravação. O caminho absoluto do Node pode conter letras ASCII, números, barras, pontos, hífens, sublinhados e sinais de mais.

A unidade precisa estar ativa e habilitada com `Linger=yes` para iniciar sem login. Mantenha o vínculo direto em `~/.config/systemd/user/default.target.wants/`. A verificação recusa qualquer complemento (drop-in). O executor confere separadamente os caminhos reais da pasta pessoal, do Node, do script, da configuração do systemd, da unidade, da pasta do vínculo e da pasta de recortes existente. Cada caminho precisa ser direto e o `findmnt` precisa identificar ext3, ext4, XFS, Btrfs, F2FS ou ZFS.

Para cada caminho, o executor procura no `fstab` completo o ponto de montagem mais específico previsto para o próximo boot. Ele precisa coincidir com a montagem ativa. Uma entrada ainda inativa que cobriria os recortes ou o processo de limpeza impede a gravação mesmo se permitir escrita. Destinos duplicados ou uma tabela indisponível também impedem a gravação.

Cada montagem, inclusive a raiz do sistema, precisa usar a raiz do volume e ter uma entrada de montagem automática no `fstab` com a mesma origem, destino e tipo. A verificação aceita `defaults` como primeira opção. Se não conseguir interpretar todas as opções ou confirmar a montagem no próximo boot, o ensaio fica em memória.

O volume dos recortes precisa permitir escrita para excluir os arquivos. Quando a pasta ainda não existe, o volume atual da pasta pessoal precisa coincidir com o previsto para o caminho completo dos recortes. Entre `ro` e `rw`, vale a última opção. O volume do Node precisa permitir execução. Segundo o manual `mount(8)`, `user` e `users` implicam `noexec` até um `exec` posterior. Assim, `defaults,user,exec` permite executar o Node e `defaults,exec,user` impede a retenção. A prova de exclusão atual continua obrigatória.

O executor também confere o vínculo com `default.target`, o `ExecStart` carregado pelo gerenciador via `busctl` e o processo atual. Ao trocar o caminho do Node, gere a unidade novamente. Após atualizar a configuração, recarregue o gerenciador, reinicie o serviço e rode `node scripts/playback-clips.ts --check`. Sem confirmação, o ensaio continua em memória.

### Prazo e recuperação

O processo independente procura recortes na partida e a cada minuto, e agenda a exclusão no prazo original de 72 horas. Se o computador estiver desligado no vencimento, a limpeza ocorre na inicialização. A resolução cria um marcador local antes da exclusão. Falhas de acesso e arquivos ocupados voltam à próxima varredura. Se a pasta perder a proteção, restaure o dono e a proteção da pasta (ACL acima no Windows, modo `0700` no Linux). Se a resolução falhar antes de criar o marcador, repita o comando após restaurar o acesso.
