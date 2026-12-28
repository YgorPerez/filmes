# Finder fixture server for Windows x64

@NOTE@

Commit: @COMMIT@ (YgorPerez/filmes, #4669). Node @NODE@ is in `node\`, as nodejs.org publishes it (its checksum was checked). Nothing else has to be installed.

It is a test server with made-up films and people. It has no account, key or address of anybody. It listens on 127.0.0.1 only.

## Ports

The fixture app always calls `localhost:5182` (the site) and `localhost:5181` (the stand-in Google, the clips). `adb reverse` takes both to the ports of this PC. Those are 5182 and 5181 too, unless `FINDER_FIXTURE_PORT` and `FINDER_FIXTURE_GOOGLE_PORT` choose others. (`E2E_PORT` 5180 in the code is only the base they are counted from: nothing listens there.) If a port is taken, the start ends and names it. It stops no other process and picks no other port.

## Start, hidden

In PowerShell, in the folder this file is in:

```powershell
# Only when 5182 or 5181 is taken on this PC:
$env:FINDER_FIXTURE_PORT = '15182'; $env:FINDER_FIXTURE_GOOGLE_PORT = '15181'

$server = Start-Process -FilePath "$PWD\node\node.exe" -WorkingDirectory "$PWD\frontend" -ArgumentList '--import','./e2e/device-cases.ts','.output/server/index.mjs' -WindowStyle Hidden -PassThru -RedirectStandardOutput "$PWD\fixture.log" -RedirectStandardError "$PWD\fixture-errors.log"
$server.Id | Set-Content fixture.pid
```

The first start builds the fixture and takes about a minute. It is ready when `http://127.0.0.1:<site port>/saude` answers `ok`. If it does not, read `fixture-errors.log`.

`--import ./e2e/finder-fixture.ts` in the place of `device-cases.ts` starts the plain fixture of `packages/finder/README.md`: every title in 48p and 96p, with no resolver and no case below, and only a browser can approve the device.

## Each device

With 5182 and 5181 free on the PC:

```powershell
adb -s <serial> reverse tcp:5182 tcp:5182
adb -s <serial> reverse tcp:5181 tcp:5181
```

With the other ports:

```powershell
adb -s <serial> reverse tcp:5182 tcp:15182
adb -s <serial> reverse tcp:5181 tcp:15181
```

To undo, one by one (never `--remove-all`: other tools may have theirs):

```powershell
adb -s <serial> reverse --remove tcp:5182
adb -s <serial> reverse --remove tcp:5181
```

## Sign in

In the app, "Entrar com senha": `casa-fixture`, then the password, then the profile Bruno. Each start makes up a password of six digits and new data, so sign in again after a restart. It is in `fixture.log`:

```powershell
Select-String 'enter the app as' fixture.log
```

`$env:FINDER_FIXTURE_PASSWORD`, set before the start, chooses it instead.

A browser of this PC works too, at `http://localhost:<site port>` (not 127.0.0.1): "Entrar com Google", `bruno@example.org`. To approve a code of the app, open `http://localhost:<site port>/tv?codigo=<code>`; the link the device shows has the port 5182, which is only right on the device. The browser is for signing in and approving: with other ports it plays no film.

## Cases

`http://127.0.0.1:<Google port>/casos` lists the titles and the login. `/casos/cair` drops the connection of every clip and refuses new ones, `/casos/calar` has every 720p answer and send nothing of its film, `/casos/cortar` drops the 1080p alone, `/casos/voltar` ends all three, `/casos/preparado` makes the files being prepared ready. `/casos/devagar` makes every link take 10 s, so that there is time to pick a quality while a title opens, and `/casos/depressa` ends that. `fixture.log` says which file each play opened.

A file that has to be downloaded moves 1% a second, up to 99%, and is there only after `/casos/preparado`. `/casos/baixar` starts every download anew: ask for it before each case of the wait. Meanwhile `/casos/parado` holds the downloads where they are, `/casos/mudo` has the debrid say nothing of them, and `/casos/anda` ends both.

| Title              | Files                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------- |
| O Farol de Areia   | 1080p plays; the only 720p takes 10 s to open                                            |
| Maré Baixa         | 1080p takes 10 s to open; 720p opens at once                                             |
| Cidade de Vidro    | 1080p plays; the 720p is being prepared                                                  |
| As Horas Lentas    | 1080p plays; of the two 720p, one is refused and one is gone, and only the 1080p is left |
| Curta da Madrugada | the same, with a 480p left                                                               |
| Noite de Estreia   | 1080p plays and the 720p is refused, both in Portuguese alone; 480p is only in English   |
| Ponte Aérea        | 1080p in Portuguese has to be downloaded; 480p in English is ready                       |
| O Último Bonde     | 720p in Portuguese plays; its 1080p has to be downloaded; 480p is only in English        |
| Rio Abaixo         | 1080p, 720p and 480p play; another 720p, listed before, has to be downloaded             |
| Sal e Ferrugem     | 1080p comes little by little, for a connection lost while it plays; 720p plays; 480p has to be downloaded |
| any other (Vento Norte) | 1080p and 720p that play                                                                 |

Bruno asks for Portuguese and then English, no other language is left out, and there is no quality limit. Every film lasts 1 minute there, as its clips do: the app leaves a file that is not as long as its film.

## Which clip plays

Each clip says its quality and its own time in large letters, as in `1080p 00:31`, and `480p EN` is the one in English alone; a white square moves in every frame. 720p and 1080p are the same blue, and 480p is brown. `/fixture-96.webm` carries the 1080p picture here, `/fixture-wide-2160.webm` the 480p with both voices, and `/fixture.webm` the 480p with the English voice alone. `http://127.0.0.1:<Google port>/casos/pedidos` has each request of a clip: the time in UTC, the title, the quality, the size of the picture, its voices, the bytes asked for, and whether it was sent. `Select-String '^fixture: clip' fixture.log` has the same. The title is the last one that the address was given for, so it is right while one device plays one title. The quality and the size are always right.

`node\node.exe check\as-device.mjs 127.0.0.1 5182 5181` asks for all of them as the app does, when the ports are the default ones. With `$env:LONG = '1'` it also waits for the 3 minutes of a download that stands still and the 2 of one nobody can tell of. It stands for the device only by asking the server, and by following the addresses it gets. After each quality it asks for, the record may hold only clips that may play: in the language asked for, the quality picked, then the next one down, and a higher one only once none of those is left, within the ceiling of Ajustes; another language only after that, and never after a voice picked by hand. Over a film that plays, it uses the product's own rule, `replacesFilm` in `packages/finder/quality-list.ts`, to say whether the film stays. What the app itself does with an answer is only proven on the device.

## Stop

```powershell
Stop-Process -Id (Get-Content fixture.pid)
```

Only that process is stopped. It writes its data to `%TEMP%\e2e-run-<pid>-*` (the next start deletes what a stopped one left) and the built fixture to `node_modules\.cache` here.

## Limits

- The server asks nothing of the internet, and the apps built for it take no JavaScript from it (their updates are off).
- The clips are 60 s of a text and a moving square in VP8, at 24 frames a second, and their link names say nothing of their height. Each has two voices, which are quiet steady tones: Portuguese at 220 Hz and English at 440 Hz. The 480p of Noite de Estreia, Ponte Aérea and O Último Bonde has the English one alone. They prove no decoding of a real film, nor the times of a real provider.
- The slowness, the refusals and the lost connection are of this server, not of a network.
- No torrent, no poster, no real title.
