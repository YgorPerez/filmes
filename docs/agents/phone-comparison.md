# Comparar duas compilações no celular

Leia antes de pedir ao Redmi uma medida de tempo de abrir ou voltar de uma página do Finder. O comando é o `packages/finder/phone-compare-run.ts`, e o topo dele traz todos os subcomandos. A regra está em `phone-compare.ts`, e a origem das margens, em `phone-margins.json`.

## Quando medir

- **Meça** quando a decisão depende de milissegundos: a mudança custa código ou risco e só vale se a página ficar mais rápida, ou pode deixar uma página mais lenta e nenhum teste mostra isso.
- **Não meça** uma mudança que só tira uma espera e tem teste. Escreva isso no PR.
- Junte numa medida as mudanças que esperam, cada uma com o próprio veredito. Uma página errada na B reprova todas.

Quanto um PR espera está em "Verificar", no `AGENTS.md`.

**O veredito só cobre o tempo até a resposta, o tempo até a página parar e a página em que cada comando terminou.** Ele não cobre memória, trabalho por quadro nem teclado: se a mudança pode piorar um deles, meça-o à parte ou diga no PR que ficou sem medir.

## Escrever o plano

Gere os dois APKs com `apk:lab` (`packages/finder/README.md`): A é a base e B, a base com as mudanças. Dê push dos commits e escreva o plano:

```json
{
  "ticket": "filmes#6352",
  "app": "cloud.temestudo.finder.lab",
  "profile": "Bruno",
  "server": "<commit do servidor de laboratório>",
  "builds": {
    "a": { "apk": "a.apk", "commit": "<commit>" },
    "b": { "apk": "b.apk", "commit": "<commit>" }
  },
  "changes": {
    "#6310": { "gain": ["back-list"], "touches": ["open-list"] }
  },
  "control": "back-settings"
}
```

- `gain`: o que a mudança tem de deixar mais rápido. Com dois, ela precisa ganhar nos dois.
- `touches`: o que mais ela pode afetar. Na dúvida, inclua: o que fica fora não é julgado.
- `control`: um tipo que nenhuma das mudanças pode afetar.
- Os tipos são `open-` e `back-` com `shelf`, `list`, `settings` ou `playback`. Cada página a mais custa minutos.
- **`pause`: deixe fora.** As margens só valem para a pausa de 3 s até a conferência da pausa passar. O plano recusa uma pausa cuja rota não cabe nos 180 s de um vídeo.

Para conferir a pausa, use só a compilação `a` e `"pauses": [3000, 1500]` no lugar de `changes`, `control` e `pause`. Se passar, use `"pause": 1500` nos planos seguintes. Se não, confira 2000; se também não, fique em 3 s.

## Pedir

```sh
node packages/finder/phone-compare-run.ts package plano.json <pasta nova>
```

Ele escreve `request.json`, `plan.zip` e os APKs, com hashes, commits, passos e minutos tirados do plano, e imprime o `devq validate` com os arquivos. Rode-o na pasta, com o Build Tools 36.0.0 do Android no `PATH` (o `devq` não lê o certificado pelo 37). Depois envie com `devq submit` e os mesmos arquivos (`devq help request`). Para mudar o pedido, mude o plano e gere outra pasta.

## Quando uma execução para

O `run` e o `finish` saem com código 4 e imprimem o motivo e o que fazer. Os motivos e as instruções estão em `phone-stops.ts`, e o pedido à fila os repete.

- **Reprovam a B:** uma página do plano que não abriu, a rota que terminou em outra página ou o app que morreu no meio dela.
- **Não reprovam ninguém:** outro app na frente, a tela que não se deixou ler, a página de erro do servidor ou uma página fora do plano que não abriu no ensaio. Conserte a causa e dê o mesmo `run`.
- **Um vídeo que não se deixa ler** é posto de lado, e o `run` o grava de novo. Na segunda falha da mesma gravação, devolva o pedido.
- **Ctrl-C no `run`** libera o celular antes de sair, e o próximo `run` continua dali.

O texto do erro fica em `OUT/stops.json`, na máquina do guardião. Para `OUT/send` vão só o motivo e um código.

## Ler o veredito

O guardião devolve `verdict.txt`, com uma resposta por mudança e o motivo de cada parte que não passou:

- **`passed`**: ganhou o que devia e não piorou o que pode afetar.
- **`failed`**: o ganho não veio, um tipo ficou mais lento, ou a B abriu uma página errada ou morreu no meio da rota. É um resultado: não meça de novo.
- **`unproven`**: o ruído não deixa decidir. Não conte como ganho nem como perda.

## Estender

Estenda só um `unproven` de tempo que ainda muda a decisão. O segundo bloco leva a margem a 0,7 da atual: se os números da linha continuariam dentro dela, pare e registre `unproven`. Se o motivo é uma página que ninguém olhou, falta o `look`, não outro bloco.

Com o mesmo plano e os mesmos APKs, rode `package` com `--blocks 2` e uma pasta nova. O pedido faz só as 12 gravações que faltam, na máquina que guardou as primeiras.
