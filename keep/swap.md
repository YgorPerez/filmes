## Trocar o servidor de teste do Redmi, sem o app sair da conta

O servidor **antigo** (processo 22704, portas 5181 e 5182) dá lugar ao **novo**, nas mesmas portas e com os mesmos dados. O outro servidor (41868, portas 15181 e 15182) **não é tocado**. São só dados de teste.

- **Não feche o app do Redmi, não instale outro APK e não entre de novo** antes do fim: a altura lembrada ("· 480p") só existe na memória do app aberto.
- **Não suba nenhum outro servidor de teste** antes do passo 5. Cada servidor, **só ao subir**, apaga as pastas dos que já **pararam**. Ele não toca na pasta de um que está rodando, e um que já subiu (41868) não apaga mais nada.
- Rode tudo na **mesma** janela do PowerShell, um bloco por vez. Se aparecer **PARE**, pare e me mande o que apareceu.

**0. Os nomes.** Descompacte o servidor novo numa pasta própria e troque só o caminho dele.

```powershell
$velho = 22704; $outro = 41868
$novo   = 'C:\caminho\da\pasta\do\servidor\novo'
$dados  = "$env:USERPROFILE\finder-dados"
if (Test-Path $dados) { Write-Host "PARE: $dados já existe" }
if (-not (Test-Path "$novo\node\node.exe")) { Write-Host "PARE: o servidor novo não está em $novo" }
```

**1. Quem é quem.** Só lê.

```powershell
Get-CimInstance Win32_Process -Filter "ProcessId = $velho or ProcessId = $outro" | Format-List ProcessId, CreationDate, ExecutablePath, CommandLine
Get-NetTCPConnection -State Listen -LocalPort 5181,5182,15181,15182 -ErrorAction SilentlyContinue | Sort-Object LocalPort | Format-Table LocalPort, OwningProcess
$antigo = Split-Path (Split-Path (Get-CimInstance Win32_Process -Filter "ProcessId = $velho").ExecutablePath)
function EhOVelho {
  $p = Get-CimInstance Win32_Process -Filter "ProcessId = $velho"
  $portas = @(Get-NetTCPConnection -State Listen -OwningProcess $velho -ErrorAction SilentlyContinue | ForEach-Object LocalPort)
  $pasta = @(Get-ChildItem $env:TEMP -Directory -Filter "e2e-run-$velho-*")
  $p -and $p.Name -eq 'node.exe' -and $p.ExecutablePath -eq "$antigo\node\node.exe" -and (Get-Content "$antigo\COMMIT") -like '2811faad1*' -and $p.CommandLine -like '*device-cases.ts*' -and $portas -contains 5181 -and $portas -contains 5182 -and $pasta.Count -eq 1
}
if (EhOVelho) { $viva = (Get-ChildItem $env:TEMP -Directory -Filter "e2e-run-$velho-*").FullName + '\live'; "É o antigo. Os dados dele: $viva" } else { Write-Host 'PARE: o processo não é o servidor antigo' }
```

O nome da pasta de dados leva o número do processo: `e2e-run-22704-…` é a do antigo, e `e2e-run-41868-…` a do outro.

**2. O arquivo de ajuda.** Salve o conteúdo do fim deste comentário como `keep-data.mjs` na pasta `frontend` do servidor novo, e confira:

```powershell
$ajuda = "$novo\frontend\keep-data.mjs"
$texto = [IO.File]::ReadAllText($ajuda).Replace("`r`n", "`n").TrimEnd("`n") + "`n"
$soma = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash((New-Object Text.UTF8Encoding $false).GetBytes($texto))).Replace('-', '').ToLower()
if ($soma -eq 'f665701d36d19cc1eac97c3cd95303a4d38be11edce891410fd94bdfb2986345') { 'O arquivo está certo' } else { Write-Host "PARE: o arquivo é outro ($soma)" }
```

**3. Uma cópia com o servidor ainda rodando.** Nada para. Cada banco é copiado pelo próprio SQLite, que inclui o que ainda não foi gravado no arquivo principal, e a cópia é conferida.

```powershell
& "$novo\node\node.exe" $ajuda copy $viva "$dados\antes"
```

Tem de dizer **CÓPIA BOA**. Ela é a reserva.

**Agora olhe o Redmi, sem apertar Play:** abra a página de Ponte Aérea. O botão deve dizer **"Continuar de 0:05 · 480p"**. O "· 480p" é justamente o que está na memória do app. Abrir a página só pede a lista de fontes: não toca nada e não muda isso. Se disser só "Continuar de 0:05", ou "Assistir", a altura já se perdeu: siga assim mesmo e, no fim, refaça o estado com A4.

**4. Parar só o antigo, e a cópia que vale.** Ele é conferido de novo no instante de parar.

```powershell
if ((EhOVelho) -and (Test-Path "$dados\antes\engine\filmes-users.sqlite")) {
  Stop-Process -Id $velho; Wait-Process -Id $velho -ErrorAction SilentlyContinue
  & "$novo\node\node.exe" $ajuda copy $viva "$dados\final"
  if ($LASTEXITCODE -eq 0) { $usar = "$dados\final" } else { $usar = "$dados\antes" }
  & "$novo\node\node.exe" $ajuda compare "$dados\antes" $usar
  "Vai usar: $usar"
} else { Write-Host 'PARE: o processo não é mais o antigo, ou falta a cópia do passo 3. Nada foi parado' }
```

Vale a segunda cópia, feita com ele parado. "Iguais" é o esperado se ninguém usou o app no meio; se diferir, só `bruno.md` (onde ele parou) é normal.

**5. Subir o novo, nas portas 5181 e 5182.** O `adb reverse` do Redmi não muda.

```powershell
function Sobe($pasta, $registro) {
  Remove-Item env:FINDER_FIXTURE_PORT, env:FINDER_FIXTURE_GOOGLE_PORT, env:FINDER_FIXTURE_PASSWORD -ErrorAction SilentlyContinue
  $env:KEEP_DATA = $usar
  $s = Start-Process -FilePath "$pasta\node\node.exe" -WorkingDirectory "$pasta\frontend" -ArgumentList '--import','./keep-data.mjs','.output/server/index.mjs' -WindowStyle Hidden -PassThru -RedirectStandardOutput "$pasta\$registro.log" -RedirectStandardError "$pasta\$registro-erros.log"
  Remove-Item env:KEEP_DATA
  foreach ($i in 1..120) { Start-Sleep 1; if ($s.HasExited -or (curl.exe -s http://127.0.0.1:5182/saude) -eq 'ok') { break } }
  if (-not $s.HasExited -and (Select-String -Quiet 'goes on with' "$pasta\$registro.log")) { "NO AR com os dados do antigo: processo $($s.Id)" } else { Write-Host 'PARE: não subiu'; Get-Content "$pasta\$registro-erros.log" -Tail 10 }
  $s
}
$servidor = Sobe $novo 'troca' | ForEach-Object { if ($_ -is [string]) { Write-Host $_ } else { $_ } }
$servidor.Id | Set-Content "$novo\fixture.pid"
if (Get-Process -Id $outro -ErrorAction SilentlyContinue) { "O outro ($outro) continua" }
```

**Vale a senha do servidor antigo**, se o app pedir; a que o registro novo mostra não entra. O app **não** deve pedir.

**6. Conferir no Redmi.** Volte ao Início e abra Ponte Aérea: a página diz **"1min"** (é o servidor novo; pode mostrar 1h41 por um instante) e o botão ainda diz "Continuar de 0:05 · 480p". Só então comece o teste.

**Se algo falhar: voltar ao antigo,** com os mesmos dados e nas mesmas portas.

```powershell
if ($servidor -and -not $servidor.HasExited) { Stop-Process -Id $servidor.Id; Wait-Process -Id $servidor.Id -ErrorAction SilentlyContinue }
Copy-Item $ajuda "$antigo\frontend\"
$servidor = Sobe $antigo 'volta' | ForEach-Object { if ($_ -is [string]) { Write-Host $_ } else { $_ } }
```

Se `$usar` estiver vazio (falhou antes do passo 4), nada parou: o antigo ainda está no ar, e não há o que voltar. O que o app fez no servidor novo não volta para o antigo.

<details><summary><code>keep-data.mjs</code> (SHA-256 <code>f665701d36d19cc1eac97c3cd95303a4d38be11edce891410fd94bdfb2986345</code>)</summary>

```js
// The data of a fixture server of the devices (made-up people and films only), carried
// over to the next one, so that an app stays signed in with what it kept.
//   node keep-data.mjs copy <folder `live` of a server> <new folder>    and checks the copy
//   node keep-data.mjs compare <copy> <another copy>
// And in the folder `frontend` of a bundle, in the place of `--import ./e2e/device-cases.ts`:
//   KEEP_DATA=<a copy>  node --import ./keep-data.mjs .output/server/index.mjs
// The folder it reads is never changed.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { isMainThread } from 'node:worker_threads'

const CASA = join('engine', 'data', 'households', 'casa-do-bruno.md')
const USERS = join('engine', 'filmes-users.sqlite')
const isData = (folder) => fs.existsSync(join(folder, CASA)) && fs.existsSync(join(folder, USERS))
const hashOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16)
const stop = (why) => {
  console.error(`PARE: ${why}`)
  process.exit(1)
}

/** Every file, without the two that SQLite keeps beside an open database. */
const filesOf = (folder) =>
  fs
    .readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile() && !/-(wal|shm)$/.test(one.name))
    .map((one) => relative(folder, join(one.parentPath, one.name)))
    .sort()

/** What a database says, table by table. */
function tablesOf(path) {
  using db = new DatabaseSync(path, { readOnly: true })
  const names = db
    .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%' ORDER BY name")
    .all()
  return new Map(
    names.map(({ name }) => {
      const rows = db.prepare(`SELECT * FROM "${name}"`).all().map((row) => JSON.stringify(row, (_, v) => (v instanceof Uint8Array ? hashOf(v) : v)))
      return [name, hashOf(rows.sort().join('\n'))]
    }),
  )
}

async function copy(from, to) {
  if (!isData(from)) stop(`${from} não é a pasta de dados de um servidor de teste`)
  if (fs.existsSync(to)) stop(`${to} já existe`)
  let databases = 0
  const files = filesOf(from)
  for (const file of files) {
    const [source, target] = [join(from, file), join(to, file)]
    fs.mkdirSync(dirname(target), { recursive: true })
    if (!file.endsWith('.sqlite')) {
      // A file the server writes meanwhile is read again until two readings agree.
      let text = fs.readFileSync(source)
      for (let again; !(again = fs.readFileSync(source)).equals(text); text = again);
      fs.writeFileSync(target, text)
      continue
    }
    // SQLite's own copy of a database in use, with what is only in its -wal yet.
    using db = new DatabaseSync(source, { readOnly: true })
    await backup(db, target)
    using copied = new DatabaseSync(target)
    const { integrity_check: said } = copied.prepare('PRAGMA integrity_check').get()
    if (said !== 'ok') stop(`${file}: ${said}`)
    databases++
  }
  const casa = fs.readFileSync(join(to, CASA), 'utf8')
  if (!isData(to) || !casa.includes('household_login')) stop('a cópia está incompleta')
  console.log(`CÓPIA BOA: ${files.length} arquivos, ${databases} bancos íntegros, em ${to}`)
}

function compare(a, b) {
  const [one, other] = [new Set(filesOf(a)), new Set(filesOf(b))]
  const differ = [...new Set([...one, ...other])].flatMap((file) => {
    if (!one.has(file) || !other.has(file)) return [`${file} só está em uma`]
    if (!file.endsWith('.sqlite'))
      return fs.readFileSync(join(a, file)).equals(fs.readFileSync(join(b, file))) ? [] : [file]
    const [before, after] = [tablesOf(join(a, file)), tablesOf(join(b, file))]
    return [...new Set([...before.keys(), ...after.keys()])]
      .filter((name) => before.get(name) !== after.get(name))
      .map((name) => `${file}, tabela ${name}`)
  })
  console.log(differ.length ? `As duas diferem em:\n  ${differ.join('\n  ')}` : 'As duas cópias são iguais')
}

async function serve() {
  const from = process.env.KEEP_DATA ?? ''
  const where = "WHERE household = 'casa-do-bruno'"
  let to, password
  if (isMainThread) {
    if (!from || !isData(from)) stop(`KEEP_DATA não é a pasta de dados de um servidor de teste: ${from}`)
    const make = fs.mkdtempSync
    fs.mkdtempSync = (prefix, ...rest) => {
      const folder = make(prefix, ...rest)
      if (/e2e-run-\d+-$/.test(String(prefix))) {
        // Where there is a copy already, the server makes none of the clean fixture.
        to = join(folder, 'live')
        fs.cpSync(from, to, { recursive: true })
        using db = new DatabaseSync(join(to, USERS))
        password = db.prepare(`SELECT * FROM household_passwords ${where}`).get()
      }
      return folder
    }
    syncBuiltinESMExports()
  }
  await import(pathToFileURL(resolve('e2e/device-cases.ts')).href)
  if (!isMainThread) return
  // It set the login of the Casa anew, which ends every device's: the earlier login, its
  // password and its devices come back.
  fs.copyFileSync(join(from, CASA), join(to, CASA))
  using db = new DatabaseSync(join(to, USERS))
  const columns = Object.keys(password).map((one) => `${one} = ?`)
  db.prepare(`UPDATE household_passwords SET ${columns.join(', ')} ${where}`).run(...Object.values(password))
  console.log('fixture: goes on with the data of an earlier server, and with ITS password')
}

if (basename(process.argv[1] ?? '') !== 'keep-data.mjs') await serve()
else {
  const [, , what, a, b] = process.argv
  if (what === 'copy' && b) await copy(resolve(a), resolve(b))
  else if (what === 'compare' && b) compare(resolve(a), resolve(b))
  else stop('use: copy <pasta live> <pasta nova>, ou compare <cópia> <cópia>')
}
```

</details>
