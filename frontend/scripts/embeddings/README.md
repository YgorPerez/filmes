# Vetores do enredo (`pnpm embeddings`)

Um vetor por filme, do enredo da Wikipedia em inglês (senão a sinopse do TMDB) com as palavras-chave do TMDB (#1412, mapa #1401, ADR 0009). O modelo é o `Qwen3-Embedding-4B`, em fp16, rodando na RTX 3060 do PC do Dono, no WSL2 Ubuntu. Nada disso roda no motor nem passa por API: o Windows do mesmo PC prepara os textos e junta os vetores, e os arquivos passam por uma pasta que o WSL vê em `/mnt/c`, nunca pelo git.

```
Windows                             WSL2 Ubuntu (GPU)
pnpm embeddings prepare  ────────▶  texts.jsonl
                                     python run.py
pnpm embeddings merge    ◀────────  vectors.jsonl.gz
pnpm db:publish --build
```

Nos comandos abaixo, `REPO` é o repositório e `LOTE` uma pasta fora dele, por exemplo `C:/filmes-embeddings/2026-12` no Windows e `/mnt/c/filmes-embeddings/2026-12` no WSL.

## Uma vez: o venv no WSL2

No Windows, o driver da NVIDIA já dá a GPU ao WSL2 (`nvidia-smi` no Ubuntu mostra a RTX 3060). No Ubuntu:

```sh
sudo apt install -y python3-venv
mkdir -p ~/filmes-embeddings && cd ~/filmes-embeddings
cp "$REPO"/frontend/scripts/embeddings/{run.py,requirements.txt} .
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -c 'import torch; print(torch.cuda.is_available(), torch.cuda.get_device_name(0))'
```

O último comando deve dizer `True NVIDIA GeForce RTX 3060`. O modelo (uns 8 GB) baixa do Hugging Face na primeira execução e fica em `~/.cache/huggingface`. Quando `run.py` ou `requirements.txt` mudarem no repositório, copie-os de novo e rode o `pip install` outra vez.

## Teste de fumaça

Antes do lote inteiro, confira o formato sem modelo e depois com o modelo em poucos filmes. Com os textos da fixture (copiados do repositório):

```sh
cd ~/filmes-embeddings
cp "$REPO/tests/fixture/embeddings/texts.jsonl" smoke-texts.jsonl
rm -f smoke-fake.jsonl smoke.jsonl
.venv/bin/python run.py --texts smoke-texts.jsonl --out smoke-fake.jsonl --model fake --dims 4
.venv/bin/python run.py --texts smoke-texts.jsonl --out smoke.jsonl --model Qwen/Qwen3-Embedding-4B --limit 3
.venv/bin/python -c 'import json, math; v = [json.loads(l) for l in open("smoke.jsonl")]; print(len(v), {len(x["vector"]) for x in v}, [round(math.hypot(*x["vector"]), 4) for x in v])'
```

O primeiro escreve 3 linhas de 4 números sem tocar na GPU. O segundo carrega o modelo em `cuda (torch.float16)`, e o último deve imprimir `3 {1024} [1.0, 1.0, 1.0]`. O `merge` recusa esses vetores (o modelo da fixture é outro): servem só para ver que a GPU funciona.

## O lote

1. **Windows** (Git Bash), com o banco em dia (`pnpm db:pull` ou o do `db:build`) e o `FILMES_TMDB_CHAVE` para as sinopses que o cache não tem:

   ```sh
   pnpm embeddings prepare --out "$LOTE"
   ```

   Escreve `$LOTE/texts.jsonl`: os Candidatos e os filmes com Nota ou na Watchlist que ainda não têm vetor do modelo no dump fixado. Os textos ficam em `$LOTE/inputs.jsonl`: rodar de novo com a mesma pasta não busca a Wikipedia outra vez. `--model <id>` prepara para outro modelo (todos os filmes de novo).

2. **WSL2**:

   ```sh
   cd ~/filmes-embeddings
   cp "$LOTE/texts.jsonl" .
   .venv/bin/python run.py --texts texts.jsonl --out vectors.jsonl
   gzip -kf vectors.jsonl
   cp vectors.jsonl.gz "$LOTE/"
   ```

   `run.py` acrescenta a `vectors.jsonl` e pula os filmes que já estão lá: se parar, rode de novo. Na RTX 3060, com os padrões, um texto perto dos 2048 tokens leva uns 0,7 s (um de 500 palavras, uns 0,2 s) e a placa chega a uns 11,9 dos 12 GB. Sem memória na GPU, diminua `--batch-size` (8) ou `--max-tokens` (2048). Apague `vectors.jsonl` antes de um lote novo.

3. **Windows**:

   ```sh
   pnpm embeddings merge --out "$LOTE"
   pnpm db:publish --build
   ```

   O `merge` confere cada linha contra `texts.jsonl` (o filme, o modelo, o hash do texto, o tamanho do vetor e a norma 1) e não grava nada se uma estiver errada. Depois quantiza em int8 por dimensão, junta com o dump fixado (um modelo novo substitui todos), grava `embeddings.jsonl.gz` em `FILMES_CATALOGO` e fixa o sha256 em `config/catalog-versions.json`. Commite o manifesto; o dump fica fora do git, porque deriva do texto do TMDB. O `catalog:update` mantém o pin enquanto o arquivo está no catálogo; sem o arquivo, tira o pin e avisa em `warnings`. O dump fixado em 2026-12-26 foi refeito do banco publicado, porque o original se perdeu com o servidor-azul: os vetores e as escalas são os mesmos, e o `text_hash` dos 14.599 filmes ficou vazio.
