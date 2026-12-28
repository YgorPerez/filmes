## INTERINO, não é a entrega: o APK de teste 1146

Prova no aparelho o que o 1145 não tem: "Continuar" que espera o português (#5079), as perguntas aos 2 minutos (#5107) e a tela ligada durante a preparação (#5082).

**A sessão começa com o servidor que já está no ar (25181/25182), sem entrar de novo.** Nenhum servidor é parado. O quarto servidor, da seção 3, só serve para um passo de 12 minutos, e pode ficar para depois.

| Arquivo | O que é | SHA-256 do arquivo de dentro |
| --- | --- | --- |
| [`finder-fixture.apk`](https://github.com/YgorPerez/filmes/actions/runs/52380603643/artifacts/18086111703) | pacote `cloud.temestudo.finder.fixture`, `versionCode` 1146 | `bde5f8b9beddb8a346dc44e459431f8436e180ee4a1a2127ee11a7b0eac89916` |
| [`finder-fixture-server-windows-x64.zip`](https://github.com/YgorPerez/filmes/actions/runs/52380603643/artifacts/18085458534) | o servidor do mesmo commit, só para a seção 3 | `5f9d29b5a64fcc4c8324355b9067f513b164f12e839374d1d5d55079c4058c02` |

- **Commit do spec:** `4a536cd335b87ba2e18dadb3b6b7f4038b18df0b`. **Commit construído:** `873e7fd9eb8edc9137352cc10eb991d13eba397d`: só o número da versão muda, e vem do `master`.
- **Certificado:** `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`, o mesmo do 1145.
- **Instalar por cima do 1145:** a [construção](https://github.com/YgorPerez/filmes/actions/runs/52380603643) comparou os dois APKs: mesmo pacote, mesmo certificado, número maior, mesmos aparelhos aceitos. A instalação em si não foi feita lá: é o passo 0.
- Os links valem até 11/01/2027.
- **Falha conhecida, que não conta contra ele:** se todos os arquivos de um título levam mais de 7,5 s para responder, nenhum filme abre. A correção vem na entrega.

### 1. Instalar e ligar ao servidor que já está no ar

O Redmi primeiro. A TCL usa os mesmos comandos, com o serial dela, quando estiver à mão. **Um aparelho de cada vez**: os `caso …` valem para os dois.

```powershell
adb devices                                       # copie o serial do aparelho
Get-FileHash .\finder-fixture.apk                 # tem de ser o da tabela
adb -s <serial> install -r .\finder-fixture.apk   # por cima, sem desinstalar: guarda os dados
adb -s <serial> shell dumpsys package cloud.temestudo.finder.fixture | Select-String versionCode     # 1146
adb -s <serial> reverse tcp:5182 tcp:25182        # o cabo desligado desfaz isto: repita
adb -s <serial> reverse tcp:5181 tcp:25181
adb -s <serial> reverse --list                    # as duas linhas, e nenhuma tcp:8081
```

- Se o `install` recusar, **não desinstale**: pare e me mande a mensagem.
- Na tela: Você › Sobre o Finder, "Código para suporte" deve ser só **`1146`**. Se aparecer "Atualização pronta", não aperte "Atualizar".
- **O login deve continuar valendo**: é o mesmo servidor, e a instalação guarda os dados. Se o app pedir a senha, ela está na linha `enter the app as` do `fixture.log` da pasta **daquele** servidor: leia-a no PC, e não a copie para nenhum comentário.
- **Não volte ao 1145:** o Android recusa um número menor. O 1146 funciona com esse servidor.
- **Bloqueio de tela do Redmi: 15 ou 30 s.** É ele que os passos 1, 5 e 6 testam.
- Use a janela do PowerShell desse servidor, que tem `caso`, `limpo` e `pedidos`.

### 2. Os passos, na ordem do que provam

Os minutos são estimativa, pelos tempos das regras e dos clipes. **Pode parar em qualquer linha.** Os passos 1 a 4 seguem um do outro, sem fechar o app. Nos demais, antes: saia do título, Qualidade em Automática, `limpo`.

| Nº | Título | Faça | Deve aparecer | Prova | Min | Total | Redmi | TCL |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | | A seção 1 | `1146`, sem pedir a senha | instala por cima e guarda os dados | 3 | 3 | PENDENTE | PENDENTE |
| 1 | Ponte Aérea | `limpo`, Play ("Assistir filme" ou "Começar do início"). Com o aviso de "preparando" na tela, `caso parado`, e **não toque no aparelho** | **A tela fica acesa** os 3 min 30 s, apesar do bloqueio. Depois o inglês começa sozinho: marrom, "480p EN". Deixe 10 s e saia | a tela (#5082), e o estado para os 3 seguintes | 5 | 8 | PENDENTE | PENDENTE |
| 2 | Ponte Aérea | `caso anda; caso baixar`, e **"Continuar"**. Espere 20 s e saia | O aviso de "preparando", e **nada em inglês**. No 1145 o inglês voltava aqui | #5079 | 1 | 9 | PENDENTE | PENDENTE |
| 3 | Ponte Aérea | **"Começar do início"**. Espere 20 s e saia | O mesmo, e nada em inglês | #5079 e #5085 juntos | 1 | 10 | PENDENTE | PENDENTE |
| 4 | Ponte Aérea | **"Continuar"** outra vez, e `caso preparado` | Em até 10 s, português: azul, "1080p", **perto de onde o inglês parou** (0:10), e não em 00:00. Deixe 15 s: não troca sozinho | o lugar | 1 | 11 | PENDENTE | PENDENTE |
| 5 | Ponte Aérea | Play. Com o aviso na tela, `caso mudo`, e **não toque em nada** | Tela acesa. Em 2 min a 2 min 30 s: "Tentar novamente", "Próxima fonte", "Cancelar" (na TCL, o foco no primeiro). **Só então** a tela apaga sozinha, no tempo do bloqueio | A5 e o fim da tela ligada | 4 | 15 | PENDENTE | PENDENTE |
| 6 | Ponte Aérea | Acenda a tela, `caso anda`, "Tentar novamente"; com o aviso de volta, **"Cancelar"**. Não toque mais | Volta ao título, e a tela apaga sozinha no tempo do bloqueio | "Cancelar" solta a tela | 1 | 16 | PENDENTE | PENDENTE |
| 7 | Ponte Aérea | `limpo`, Play. Com o aviso na tela, `adb -s <serial> reverse --remove tcp:5182`, e não toque em nada | As mesmas opções, em 2 min a 2 min 30 s. Depois: `adb -s <serial> reverse tcp:5182 tcp:25182`, `caso preparado`, "Tentar novamente": começa em português | os 2 minutos do player (#5107) | 4 | 20 | PENDENTE | PENDENTE |
| 8 | Ponte Aérea | `limpo`, Play. Com o aviso na tela, aperte o **botão de energia** | A tela apaga e trava, como sempre. A espera acaba ali: nada começa sozinho depois | o botão de energia continua mandando | 1 | 21 | PENDENTE | não se aplica |
| 9 | O Último Bonde | Play, Qualidade › 1080p. Aos 20 s, `caso preparado`. Depois, o mesmo com o filme em **pausa** | O filme segue com o aviso, e há **uma** troca no mesmo ponto. Em pausa, continua em pausa, e a tela fica acesa enquanto o aviso está nela | B1 a B4 no 1146 | 4 | 25 | PENDENTE | PENDENTE |
| 10 | Noite de Estreia | Play, 20 s sem tocar | Continua em 1080p | C1 no 1146 | 1 | 26 | PENDENTE | PENDENTE |

**Se a sessão for menor:** 11 minutos (até o passo 4) provam o mais novo. O passo 1 não tem atalho: os 3 minutos são a regra do servidor, e "Assistir em outro idioma" não serve, porque uma escolha à mão segue outra regra. **Podem ficar de fora:** 8, 9 e 10, que repetem o que já se viu ou o que não mudou.

Para conferir a altura que o app mandou, nos passos 2 a 4 (tem de dizer `remembered height 480`):

```powershell
Select-String 'play asked' "$novo\fixture.log" | Select-Object -Last 3 | ForEach-Object Line
```

**Não use Sal e Ferrugem nesta sessão** (F1 a F3, E8, J8). O clipe que chega aos poucos nesse título demora uns 30 s para abrir no app. É uma falha do servidor de teste, nos dois servidores, e não do app.

### 3. Só se houver tempo: o quarto servidor, para a pergunta dos 10 minutos (#5084)

| | O que está no ar (25181/25182, `88f991959`) | O quarto (35181/35182, deste commit) |
| --- | --- | --- |
| Passos 0 a 10 | **prova** | prova também |
| A pergunta depois de 10 minutos com velocidade e sem avançar | não tem: espera sem fim | **só ele prova** |
| Entrar de novo no app | não | **sim**: ele não conhece o login |

Ele sobe ao lado dos três que já rodam, numa pasta só dele e com dados só dele. Os processos 22704, 41868 e o de 25181/25182, e as pastas deles, **não são parados, copiados nem escritos**. Descompacte o arquivo numa pasta **nova** e abra uma **janela nova** do PowerShell só para ele. Se aparecer **PARE**, pare e me mande essa linha.

```powershell
$novo = 'C:\caminho\da\pasta\nova'      # só isto muda
$site = 35182; $casos = 35181
function Vivo($porta) { (curl.exe -s -m 10 "http://127.0.0.1:$porta/saude") -eq 'ok' }
$certo = $true
if (-not (Test-Path "$novo\node\node.exe") -or (Get-Content "$novo\COMMIT") -notlike '873e7fd9e*') { $certo = $false; Write-Host 'PARE: o servidor novo não está nessa pasta' }
if (Get-NetTCPConnection -State Listen -LocalPort $site,$casos -ErrorAction SilentlyContinue) { $certo = $false; Write-Host 'PARE: 35181 ou 35182 já está em uso neste PC' }
"Antes: o de 5182 responde: $(Vivo 5182); o de 15182 responde: $(Vivo 15182); o de 25182 responde: $(Vivo 25182)"
if ($certo) { 'Tudo certo para subir' }
```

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
  "Depois: o de 5182 responde: $(Vivo 5182); o de 15182 responde: $(Vivo 15182); o de 25182 responde: $(Vivo 25182)"
}
function caso($o) { curl.exe -s "http://127.0.0.1:$casos/casos/$o" | Out-Null }
function limpo { caso voltar; caso depressa; caso anda; caso baixar }
function pedidos { (curl.exe -s "http://127.0.0.1:$casos/casos/pedidos" | ConvertFrom-Json).requests | Select-Object -Last 8 | Format-Table }
```

```powershell
adb -s <serial> reverse tcp:5182 tcp:35182
adb -s <serial> reverse tcp:5181 tcp:35181
```

Entre de novo, com a senha do `fixture.log` da pasta **nova** (leia no PC, não a copie). Então:

| Nº | Título | Faça | Deve aparecer | Prova | Min | Redmi | TCL |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 11 | Ponte Aérea | `limpo`, Play, e não toque em nada | O aviso segue, com a tela acesa. O progresso chega a 99% em 1 min 40 s e para ali, ainda com velocidade. **Uns 10 minutos depois**: "Tentar novamente", "Próxima fonte" e "Cancelar". Nada em inglês começa sozinho | a decisão do Dono em #5084 | 13 | PENDENTE | PENDENTE |

Voltar ao servidor de antes. Nele também é preciso entrar de novo, com a senha **dele**:

```powershell
adb -s <serial> reverse tcp:5182 tcp:25182
adb -s <serial> reverse tcp:5181 tcp:25181
```

Parar só o quarto, conferindo antes que o número ainda é dele, e apagar só os dados dele:

```powershell
$id = [int](Get-Content "$novo\fixture.pid")
if ((Get-CimInstance Win32_Process -Filter "ProcessId = $id").ExecutablePath -eq "$novo\node\node.exe") {
  Stop-Process -Id $id; Wait-Process -Id $id -ErrorAction SilentlyContinue
  Remove-Item -Recurse -Force "$novo\dados"
  "O novo parou. O de 5182 responde: $(Vivo 5182); o de 15182 responde: $(Vivo 15182); o de 25182 responde: $(Vivo 25182)"
} else { Write-Host 'PARE: esse número não é mais o servidor novo. Nada foi parado' }
```

### 4. O que já foi provado sem aparelho, e o que não

- **O app deste commit com o servidor que está no ar** ([execução](https://github.com/YgorPerez/filmes/actions/runs/52379321196)): o código de verdade do app, com um player simulado. O inglês veio sozinho; "Continuar" e "Começar do início" esperaram o português; "Continuar" voltou em 15,2 s, onde o inglês parou em 15,1 s; uma troca só em O Último Bonde, no mesmo ponto; as opções vieram em 2 min 16 s com o serviço mudo, e em 2 min 18 s com o Finder sem responder; a tela pedida acesa na preparação e solta nas opções.
- {{PROVA_WINDOWS}}
- **Não provado em lugar nenhum ainda:** a instalação por cima, a tela de verdade, o som e um decodificador lento. A regra nova do #5106 (largar um arquivo que se arrasta e entrar no mesmo ponto) está provada só nos testes do app: nenhum clipe daqui se arrasta, de propósito.
