# Piloto do Motor no Windows (#5573, #5699)

Use este roteiro para testar os controles e a saída de vídeo e áudio do Motor com a página isolada do Finder. Combine a reserva do Windows com quem mede no mesmo PC. Avise antes de abrir a janela e libere a máquina ao terminar. Mantenha o terminal oculto, o Chromium headless e o volume do sistema intacto. Use somente o WebM que o script gera. Não use contas, links externos, gravações de terceiros nem a instalação oficial.

## Preparar

No Windows x64, ponha em uma pasta temporária privada o Go compatível com o go.mod, LLVM-MinGW UCRT, os cabeçalhos do libmpv em `include/mpv`, `libmpv.dll.a` e `libmpv-2.dll`. Verifique os hashes dos arquivos com os manifestos das distribuições. Os exemplos usam `$d` para essa pasta, com Go, clang e FFmpeg no PATH da sessão e Chromium do Playwright disponível. Rode da raiz do workspace.

```powershell
$env:Path = "$d;$env:Path"
$env:CGO_ENABLED = '1'
$env:CC = 'clang'
$env:CGO_CFLAGS = "-I$d/include".Replace('\','/')
$env:CGO_LDFLAGS = "-L$d".Replace('\','/')
Push-Location packages/pc-service
go test -tags mpvpilot ./pilot -run TestOnly
go build -tags mpvpilot -o "$d/motor-pilot.exe" ./pilot
Pop-Location
pnpm --filter frontend exec vp test run scripts/motor-pilot.test.ts
```

## Capturar e analisar

1. Execute `node frontend/scripts/motor-pilot.ts "$d/motor-pilot.exe" --window --capture`. Ele abre uma janela, toca o tom de 440 Hz, pausa, busca 4 s ainda em pausa, retoma e para. A barra branca nos 18 px superiores mede a posição em 10 s. A linha `private capture` informa a pasta temporária. Guarde o caminho em `$trial` só na máquina. Mantenha o manifesto, os PNGs e o PCM juntos, fora do Git e do PR.
2. Para reproduzir a análise do #5695, extraia os dois arquivos do mesmo commit em UTF-8. Use o ramo remoto enquanto ele existir ou o commit já disponível no clone.

```powershell
gh auth switch -u YgorPerez
git fetch origin ticket/5693-motor-evidence
node -e "for (const file of ['motor-capture.ts','motor-evidence.ts']) require('node:fs').writeFileSync(require('node:path').join(process.argv[1],file),require('node:child_process').execFileSync('git',['show','44ae4e3e2659a25edd62379616a573916f3119ef:frontend/scripts/'+file],{windowsHide:true}))" "$d"
node "$d/motor-capture.ts" "$trial"
```

3. Confira `passed`, cada fase, `seekOk`, `closed` e `trailingTone`. Registre a revisão, os intervalos sem amostra e a carga concorrente conhecida. Se a leitura falhar, confira o contrato antes de repetir a captura. Uma troca de analisador permite reusar a pasta original.

O WASAPI usa o próprio PID com inclusão da árvore. O piloto não inicia filhos. O capturador registra PCM s16le estéreo a 44,1 kHz por trechos contíguos, com o tempo do primeiro pacote no relógio monotônico. Preserva descontinuidades e só escreve silêncio quando a API o indica ou entrega amostras zeradas. Uma falha de captura encerra a prova. Nunca substitua por microfone ou loopback do dispositivo. A taxa de 48 kHz que o libmpv informa é a do áudio decodificado.

O PrintWindow pede só a área cliente de 320 × 180 do próprio processo. Não redimensione nem minimize a janela. O instante de fechamento é a primeira ausência observada após o último quadro ou, no máximo, o retorno da destruição do player. O evento exit marca a finalização do observador dentro do processo. O pai aguarda o processo fechar. Os pixels da janela não provam visibilidade física, foco ou ausência de outra janela na frente. O sinal capturado não prova audibilidade, idioma ou fala original.

## Interpretar e comparar

- Na captura válida, a barra parou em 4.000 ms depois da busca, o quadro ficou estável nas duas fases pausadas e as 78 janelas de áudio passaram. O observador externo encontrou a janela visível sem primeiro plano nas 189 amostras. Use uma leitura passiva do PID da janela em primeiro plano para verificar foco separadamente.
- Uma primeira versão tinha a barra transparente. Havia movimento e áudio corretos, mas a posição era indeterminada e `seekOk` falhou. Não aceite só o contador de tempo, o texto de legenda ou o pico de áudio.
- Sem opções, o script roda os controles e a recuperação sem janela. `--fallback-only` exercita a ausência e o cancelamento sem binário. `--no-captions` retira a legenda. `--window` sozinho abre somente o ensaio de Stop.
- `--compare --window` reserva cerca de 21 minutos. O mesmo WebM sintético de 620 s passa pelo HTML após ausência simulada e pelo Motor visível. Cada medição começa com a posição já avançando e dura 600 s. Há um tom breve por minuto. Não combine com `--capture`. Registre hash, ordem, tempo até avanço, tempo real, avanço de mídia, amostras repetidas e maior intervalo. O script consulta a posição a cada meio segundo mais o custo da chamada. Esperas menores podem passar despercebidas. O HTML usa um Blob local e o Motor lê o arquivo e calcula hashes de quadros. A gravação de progresso é simulada. CPU, GPU, cache e preparação da página afetam os tempos. Um par local não mede rede, estabilidade em produção nem superioridade de um player.

## CPU e memória em um controle separado (#5578)

Reserve a máquina para outro par curto. Da raiz, com o mesmo ambiente, execute os comandos abaixo. O segundo abre a janela do Motor depois do HTML. Não rode o observador externo junto.

```powershell
clang++ -O2 -static -municode frontend/scripts/motor-resources.cpp -o "$d/meter.exe" -lpsapi
& "$d/meter.exe" "$d/motor-pilot.exe"
```

O lançador põe o Node suspenso em um Job Object anônimo antes de iniciar os filhos. O modo `--resources --window` usa a mesma receita de 620 s do ensaio longo, com um novo WebM compartilhado pelas duas tentativas curtas. Compare os hashes dentro do par. Depois que a posição avança, cada modo mede 30 s. O intervalo exclui a criação do arquivo e a abertura inicial.

- A CPU da árvore é o delta dos tempos de usuário e kernel do Job, em segundos e como porcentagem da capacidade total do PC no intervalo. Inclui Node, Chromium e, no segundo modo, o Motor. A CPU ocupada do PC vem dos deltas de GetSystemTimes. A diferença estima a carga de fora da árvore. Não se consulta o consumo de outros processos.
- A cada consulta, some as áreas residentes (working sets) dos membros ativos. A média e o pico dessas somas podem contar páginas compartilhadas várias vezes e perder picos entre consultas. A RAM física usada no PC inclui tudo. Subtrair dela a soma dos working sets não dá a memória dos demais aplicativos.
- Registre os totais da máquina e da árvore em colunas separadas. O navegador continua aberto no segundo modo, os caches podem mudar e a carga externa varia. O medidor não separa GPU nem consumo por componente. Não atribua estes resultados aos 600 s.
