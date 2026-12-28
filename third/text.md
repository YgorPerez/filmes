## Redmi: um terceiro servidor de teste, isolado

O servidor novo sobe **ao lado** dos dois que já rodam, nas portas **25181 e 25182**, numa pasta só dele e com dados só dele. Os processos 22704 e 41868 e as pastas deles **não são parados, copiados nem escritos**. O APK 1145 fica como está.

| Arquivo | Commit | SHA-256 do arquivo de dentro |
| --- | --- | --- |
| [`finder-fixture-server-windows-x64.zip`](https://github.com/YgorPerez/filmes/actions/runs/52368852049/artifacts/18080149081) | `88f9919591d496a053bf56c5e84a194b56f378c9` | `c12dae0a3698fea8f74ea550fd2285ec412737ac3c16c6f8206fd6e90923d182` |

Ele traz os clipes novos (24 quadros por segundo, com a qualidade e o tempo escritos na imagem) e a correção do "Começar do início" (#5085). O link vale até 11/01/2027.

### 1. Subir

Confira o arquivo com `Get-FileHash`, descompacte-o numa pasta **nova**, e rode tudo na **mesma** janela do PowerShell, um bloco por vez. Se aparecer **PARE**, pare e me mande essa linha.

```powershell
$novo = 'C:\caminho\da\pasta\nova'      # só isto muda
$site = 25182; $casos = 25181
function Vivo($porta) { (curl.exe -s -m 10 "http://127.0.0.1:$porta/saude") -eq 'ok' }
$certo = $true
if (-not (Test-Path "$novo\node\node.exe") -or (Get-Content "$novo\COMMIT") -notlike '88f991959*') { $certo = $false; Write-Host 'PARE: o servidor novo não está nessa pasta' }
if (Get-NetTCPConnection -State Listen -LocalPort $site,$casos -ErrorAction SilentlyContinue) { $certo = $false; Write-Host 'PARE: 25181 ou 25182 já está em uso neste PC' }
"Antes: o de 5182 responde: $(Vivo 5182); o de 15182 responde: $(Vivo 15182)"
if ($certo) { 'Tudo certo para subir' }
```

O bloco abaixo grava `diz.mjs` na pasta nova. Ele só escreve no registro, a cada Play, a altura que o app lembra: é o sinal do passo 4.

```powershell
@'
import { subscribe } from 'node:diagnostics_channel'
subscribe('http.server.request.start', ({ request }) => {
  if (request.method !== 'POST' || !request.url.startsWith('/api/tv/resolver')) return
  const [push, parts] = [request.push, []]
  request.push = function (chunk, ...rest) {
    if (chunk) parts.push(Buffer.from(chunk))
    else
      try {
        const ask = JSON.parse(Buffer.concat(parts).toString('utf8'))
        console.log(`fixture: play asked: ${ask.film}, remembered height ${ask.resolution ?? 'none'}, device ${ask.context?.device ?? '-'}`)
      } catch {
        console.log('fixture: play asked: the request could not be read')
      }
    return push.call(this, chunk, ...rest)
  }
})
'@ | Set-Content -Encoding ascii "$novo\frontend\diz.mjs"
if ($certo) {
  $guarda = $env:TEMP, $env:TMP
  New-Item -ItemType Directory -Force "$novo\dados" | Out-Null
  $env:TEMP = "$novo\dados"; $env:TMP = "$novo\dados"        # os dados dele ficam na pasta dele
  $env:FINDER_FIXTURE_PORT = "$site"; $env:FINDER_FIXTURE_GOOGLE_PORT = "$casos"
  $servidor = Start-Process -FilePath "$novo\node\node.exe" -WorkingDirectory "$novo\frontend" -ArgumentList '--import','./diz.mjs','--import','./e2e/device-cases.ts','.output/server/index.mjs' -WindowStyle Hidden -PassThru -RedirectStandardOutput "$novo\fixture.log" -RedirectStandardError "$novo\fixture-errors.log"
  $env:TEMP, $env:TMP = $guarda
  Remove-Item env:FINDER_FIXTURE_PORT, env:FINDER_FIXTURE_GOOGLE_PORT
  $servidor.Id | Set-Content "$novo\fixture.pid"
  foreach ($i in 1..120) { Start-Sleep 1; if ($servidor.HasExited -or (Vivo $site)) { break } }
  if (-not $servidor.HasExited -and (Vivo $site)) { "NO AR: processo $($servidor.Id), portas $casos e $site" } else { Write-Host 'PARE: não subiu. O motivo está no fim de fixture-errors.log' }
  "Depois: o de 5182 responde: $(Vivo 5182); o de 15182 responde: $(Vivo 15182)"
}
function caso($o) { curl.exe -s "http://127.0.0.1:$casos/casos/$o" | Out-Null }
function limpo { caso voltar; caso depressa; caso anda; caso baixar }
function pedidos { (curl.exe -s "http://127.0.0.1:$casos/casos/pedidos" | ConvertFrom-Json).requests | Select-Object -Last 8 | Format-Table }
```

### 2. Ligar só o Redmi a ele

```powershell
adb devices                                       # copie o serial do Redmi
adb -s <serial> reverse tcp:5182 tcp:25182
adb -s <serial> reverse tcp:5181 tcp:25181
adb -s <serial> reverse --list                    # as duas linhas, e nenhuma tcp:8081
```

**É preciso entrar de novo.** O servidor novo não conhece o login de agora. Pela leitura do código, ao ser recusado o app esquece esse login e os arquivos que guardou: por isso o passo 3 refaz o estado. No PC, abra o `fixture.log` da pasta nova: a senha de seis dígitos está na linha `enter the app as`. Digite-a no aparelho, e **não a copie para nenhum comentário**. No app: "Entrar com senha", `casa-fixture`, a senha, perfil Bruno. Não limpe os dados do app e não reinstale nada.

A página de Ponte Aérea deve dizer **"1min"**. Se disser 1h41, o `reverse` ainda aponta para o antigo.

### 3. Refazer o estado: Ponte Aérea (A4)

Rode `limpo`. No app, **"Assistir filme"**. Quando aparecer "O serviço de debrid está preparando o arquivo", rode:

```powershell
caso parado
```

Espere **cerca de 3 minutos** sem tocar em nada. O inglês começa sozinho: marrom, "480p EN", agudo. Deixe tocar **10 s e saia antes do fim** (60 s). O botão deve dizer "Continuar de 0:10 · 480p", ou perto disso: o "· 480p" é o que o teste precisa. **Não feche o app.**

### 4. "Começar do início" depois do inglês

```powershell
caso anda; caso baixar
```

Aperte **"Começar do início"**. Deve aparecer "O serviço de debrid está preparando o arquivo…", e **nada em inglês**. Espere uns 20 s, e então:

```powershell
Select-String 'play asked: tt9000201' "$novo\fixture.log" | Select-Object -Last 1 | ForEach-Object Line
pedidos
```

- **Passou:** a linha diz `remembered height 480`, o aviso está na tela, e `pedidos` não tem linha nova de `480p` com voz `en`.
- **Não provou nada:** a linha diz `remembered height none`: a altura se perdeu. Repita o passo 3.
- **Falhou:** a linha diz `480`, e o inglês tocou.

Depois, `caso preparado`: em até 10 s começa em **azul**, "1080p", a partir de 00:00, em português, grave.

"Continuar" ainda traz o inglês no app 1145. Isso é do app, muda com o próximo APK (#5079), e não é falha deste teste.

### 5. Os passos com os clipes novos, do que mais prova ao que menos prova

**Antes de cada linha que começa com Play:** Qualidade em Automática, saia do título, rode `limpo`. Play é "Assistir filme" ou, num título que já tocou, **"Começar do início"**. O tempo escrito na imagem mostra se a troca foi **no mesmo ponto** (segue de onde estava, com até 1 s de diferença). Depois de cada um, rode `pedidos`.

| Nº | Título | Faça | Deve aparecer | `pedidos` | Resultado |
| --- | --- | --- | --- | --- | --- |
| C1 | Noite de Estreia | Play e abra Qualidade | Azul, grave. Só a linha 480p diz "só em inglês" | P1080 | PENDENTE |
| B1 | O Último Bonde | Play, Qualidade › 1080p | "O serviço de debrid está preparando o arquivo. O filme continua, e a troca acontece quando ele estiver pronto." O filme segue, com som, sem tela de carregamento | P720; nenhum 1080p | PENDENTE |
| B2 | O Último Bonde | Em B1, `caso preparado` | Em até 10 s, **uma** troca, no mesmo ponto: "Tocando em 1080p." | P1080 | PENDENTE |
| C2 | Noite de Estreia | Com o filme tocando, Qualidade › 720p | O filme continua: "720p não abriu. Continua em 1080p." Não fica marrom | nenhum 720p nem EN480 | PENDENTE |
| C3 | Noite de Estreia | Qualidade › 480p | Marrom, agudo | EN480 | PENDENTE |
| C4 | Noite de Estreia | Por cima do inglês, Qualidade › 720p | Azul, **grave**: o português maior volta a ter a vez | P1080 | PENDENTE |
| C5 | Noite de Estreia | C3 de novo, saia e, sem escolher nada, **"Continuar"**. Depois, mais uma vez com "Começar do início" | Azul, grave: o inglês não ficou guardado. **No APK do `2811faad1` pode falhar com "Continuar"**, pelo mesmo motivo de A9: anote, e repita com o APK novo | P1080 | PENDENTE |
| C6 | Noite de Estreia | `caso devagar`, Play e, já no carregamento, Qualidade › 720p | Em cerca de 10 s: "Nenhuma fonte em 720p abriu. Tocando em 1080p." Azul, grave | P1080 | PENDENTE |
| E5 | Curta da Madrugada | Play, `caso devagar`, Qualidade › 720p | O azul continua por uns 10 s, e então **uma** troca para marrom: "Nenhuma fonte em 720p abriu. Tocando em 480p." O botão diz 480p | P480; nenhum 720p | PENDENTE |
| E6 | Curta da Madrugada | E5 com cada um destes antes da escolha: pausa; velocidade 1,5× (em Opções); Voz › Inglês; Legenda › Português; legenda desligada | Tudo fica igual depois da troca, no mesmo ponto. Com a voz em inglês o tom é agudo | P480 | PENDENTE |
| E4 | As Horas Lentas | Play, Qualidade › 720p | "720p não abriu. Continua em 1080p." A imagem nunca para, e 720p some da lista. Na TCL, o foco não se perde | nenhum 720p | PENDENTE |
| E1 | O Farol de Areia | Play, Qualidade › 720p | "Mudando para 720p…"; o filme segue por uns 10 s e troca no mesmo ponto | P720 | PENDENTE |
| E2 | Maré Baixa | Play, e abra Qualidade | Carrega por uns 8 s e toca em 720p. O 1080p continua na lista, "a confirmar" | P720 | PENDENTE |
| E3 | Cidade de Vidro | Play, Qualidade › 720p, e abra a lista depois | O aviso de "preparando" e, em cerca de 1 minuto, "720p não abriu. Continua em 1080p." Na lista, 720p diz "preparando" | nenhum 720p | PENDENTE |
| E7 | Vento Norte | Play, `caso cair`, Qualidade › 720p; depois `caso voltar` e 720p de novo | Na primeira o filme continua, e 720p fica na lista. Na segunda, toca | P720 `refused`; depois P720 `sent` | PENDENTE |
| E8 | Sal e Ferrugem | Play, espere 5 s, `caso cair`; depois `caso voltar` e tente de novo | Em uns 20 s a imagem para e o app diz que não conseguiu. Depois, continua | linhas `refused`; depois `sent` | PENDENTE |
| E9 | Vento Norte | Qualidade › 720p e depois 1080p | Troca sem tela preta. Durante a troca, `adb -s <serial> shell dumpsys media.resource_manager` diz se há dois decodificadores: anote | P720; depois P1080 | PENDENTE |
| F1 | Sal e Ferrugem | Play, `caso devagar`, `caso cortar`. Uns 15 s depois, Qualidade › 720p | "Mudando para 720p…" Se o filme parar antes da troca, o 720p começa **onde ele parou** | P1080 `refused`; depois P720 | PENDENTE |
| F2 | Sal e Ferrugem | F1, com o filme em **pausa** antes da escolha | O 720p entra em pausa, no mesmo ponto. Em pausa o filme quase nunca quebra: isso só os testes do código provam | P720 | PENDENTE |
| F3 | Sal e Ferrugem | Play, Qualidade › 480p, espere o aviso de "preparando", `caso cortar`, e deixe o filme parar; depois `caso preparado` | "O serviço de debrid está preparando o arquivo. O filme começa sozinho quando ele estiver pronto." Depois, o marrom começa onde o filme parou | P1080 `refused`; depois P480 | PENDENTE |
| D2 | Rio Abaixo | Play, `caso calar`, Qualidade › 720p | O azul continua por cerca de **10 s** e vira marrom: "Nenhuma fonte em 720p abriu. Tocando em 480p." Com um decodificador só, cerca de 20 s: anote | P720 `silent`; depois P480 | PENDENTE |
| D3 | Vento Norte | Play, `caso calar`, Qualidade › 720p | Sem outro arquivo para dar a vez, ele **não** é largado aos 10 s. Em até 1 minuto: "720p não abriu. Continua em 1080p." Anote o tempo | P720 `silent` | PENDENTE |
| D1 | Rio Abaixo | Play, Qualidade › 720p | Troca em poucos segundos, **sem** o aviso de "preparando" | P720 | PENDENTE |
| J9 | O Farol de Areia | Play, sem tocar em nada | Quando os controles somem, a classificação "Livre" fica uns 5 s no canto de cima, à esquerda, **uma vez** | P1080 | PENDENTE |
| J10 | O Farol de Areia | Play e, nos primeiros segundos, Qualidade › 720p | Enquanto diz "Mudando para 720p…", a classificação **não** aparece. Depois, aparece uma vez ou não aparece: anote | P720 | PENDENTE |
| A9 | Ponte Aérea | Logo depois de A4, sem escolher nada: `caso anda; caso baixar`, e **"Continuar"**. Depois, mais uma vez com "Começar do início" | O aviso de A1, e nada em inglês. Com "Começar do início", certo já neste servidor. **"Continuar" ainda traz o inglês no app 1145**: anote, e repita com o APK novo | nenhuma linha EN480 | PENDENTE |

`P1080`, `P720`, `P480` e `EN480` são as linhas de `pedidos` com essa altura; `EN480` é a de voz `en`. Azul é 1080p ou 720p (o texto na imagem diz qual), e marrom é 480p. Grave é português, agudo é inglês. Em B6, D3 e E3, se o filme acabar antes, repita em pausa.

### 6. Voltar o Redmi ao servidor antigo, e parar só o novo

```powershell
adb -s <serial> reverse tcp:5182 tcp:5182
adb -s <serial> reverse tcp:5181 tcp:5181
```

No antigo também é preciso **entrar de novo**: a senha dele está no `fixture.log` da pasta **dele**. Nada do que o antigo guardava mudou, mas o app já esqueceu aquele login.

Parar só o novo, conferindo antes que o número ainda é dele, e apagar só os dados dele:

```powershell
$id = [int](Get-Content "$novo\fixture.pid")
if ((Get-CimInstance Win32_Process -Filter "ProcessId = $id").ExecutablePath -eq "$novo\node\node.exe") {
  Stop-Process -Id $id; Wait-Process -Id $id -ErrorAction SilentlyContinue
  Remove-Item -Recurse -Force "$novo\dados"
  "O novo parou. O de 5182 responde: $(Vivo 5182); o de 15182 responde: $(Vivo 15182)"
} else { Write-Host 'PARE: esse número não é mais o servidor novo. Nada foi parado' }
```

### O que foi provado, e o que não

- **Num Windows limpo, no PowerShell 5.1 e no 7, com os dois servidores antigos no ar** ([execução]({{RUN}})): estes mesmos blocos, com um programa no lugar do app. O novo subiu; os dois antigos continuaram respondendo, com o mesmo login, o mesmo lugar guardado e os mesmos arquivos, byte a byte; o inglês veio aos 3 minutos; "Começar do início" com a altura 480 esperou o português. Parar o novo apagou só os dados dele.
- **A limpeza que cada servidor faz ao subir** olha as pastas `e2e-run-<processo>-…` da pasta temporária e apaga só as de processos que **não existem mais**. Provado à parte, com as pastas dos dois antigos à vista: ficaram inteiras, e a de um processo morto sumiu. Se o Windows der o número de um morto a outro programa, a pasta do morto apenas fica. Aqui nem isso conta: o novo usa uma pasta temporária só dele.
- **Não provado lá:** o `adb reverse`, o app e o Redmi de verdade.
