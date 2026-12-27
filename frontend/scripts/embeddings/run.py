#!/usr/bin/env python3
"""`embeddings run` (#1412, map #1401, ADR 0009): one vector per film.

Runs in the WSL of the Owner's PC, which has the GPU, between `pnpm embeddings prepare` and
`pnpm embeddings merge` on its Windows side (README.md beside this file). It
reads the `texts.jsonl` that `prepare` wrote and appends to `vectors.jsonl`
one line per film:

    {"tconst": "tt…", "model": "Qwen/Qwen3-Embedding-4B",
     "text_hash": "<the text's sha256, as prepare gave it>",
     "vector": [0.0123, ...]}

The model is the one `prepare` named (`Qwen/Qwen3-Embedding-4B`), in fp16,
the vector cut to `--dims` (1024) and normalized to length 1. A text is a
document, so it goes without the query instruction. A film already in the
output is skipped, so a run that stopped goes on where it was.

`--model fake` writes a deterministic vector from the text's hash with the
standard library only: it checks the files' shape on any machine. `--model
<id>` runs another model (a tiny one for a CPU check); `merge` refuses its
vectors, since the model differs from the texts'.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sys
from collections.abc import Callable, Iterator, Sequence

Encoder = Callable[[Sequence[str]], list[list[float]]]


def read_texts(path: str) -> list[dict]:
    with open(path, encoding="utf-8") as file:
        return [json.loads(line) for line in file if line.strip()]


def done_films(path: str) -> set[str]:
    """The films the output already has; a cut last line is dropped."""
    if not os.path.exists(path):
        return set()
    done: set[str] = set()
    with open(path, "rb+") as file:
        lines = file.read().split(b"\n")
        kept = 0
        for line in lines:
            if not line.strip():
                kept += len(line) + 1
                continue
            try:
                done.add(json.loads(line)["tconst"])
            except (ValueError, KeyError):
                break
            kept += len(line) + 1
        file.truncate(min(kept, file.seek(0, os.SEEK_END)))
    return done


def unit(vector: Sequence[float]) -> list[float]:
    norm = math.sqrt(sum(value * value for value in vector))
    if norm == 0:
        raise ValueError("vetor nulo")
    return [round(value / norm, 7) for value in vector]


def fake_encoder(dims: int) -> Encoder:
    """A vector from the text's hash: no model, for checking the files."""

    def encode(texts: Sequence[str]) -> list[list[float]]:
        out = []
        for text in texts:
            seed = text.encode("utf-8")
            values: list[float] = []
            counter = 0
            while len(values) < dims:
                digest = hashlib.sha256(seed + counter.to_bytes(4, "big")).digest()
                values.extend(byte / 127.5 - 1 for byte in digest)
                counter += 1
            out.append(values[:dims])
        return out

    return encode


def model_encoder(model: str, dims: int, device: str | None, max_tokens: int, batch: int) -> Encoder:
    import torch
    from sentence_transformers import SentenceTransformer

    if device is None:
        device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if device == "cuda" else torch.float32
    encoder = SentenceTransformer(
        model,
        device=device,
        model_kwargs={"torch_dtype": dtype},
        tokenizer_kwargs={"padding_side": "left"},
        truncate_dim=dims,
    )
    encoder.max_seq_length = max_tokens
    print(f"{model} em {device} ({dtype})", file=sys.stderr)

    def encode(texts: Sequence[str]) -> list[list[float]]:
        vectors = encoder.encode(
            list(texts),
            batch_size=batch,
            normalize_embeddings=True,
            convert_to_numpy=True,
            show_progress_bar=False,
        )
        return [vector.astype("float32").tolist() for vector in vectors]

    return encode


def batches(items: list[dict], size: int) -> Iterator[list[dict]]:
    for at in range(0, len(items), size):
        yield items[at : at + size]


def run(args: argparse.Namespace) -> int:
    texts = read_texts(args.texts)
    models = {text["model"] for text in texts}
    if len(models) > 1:
        print(f"texts.jsonl com mais de um modelo: {sorted(models)}", file=sys.stderr)
        return 2
    model = args.model or (models.pop() if models else None)
    if model is None:
        print("texts.jsonl vazio", file=sys.stderr)
        return 0
    done = done_films(args.out)
    pending = [text for text in texts if text["tconst"] not in done]
    if args.limit is not None:
        pending = pending[: args.limit]
    # The longest first: each batch pads less, and a too-long text fails
    # at the start, not hours in.
    pending.sort(key=lambda text: -len(text["text"]))
    encode = (
        fake_encoder(args.dims)
        if model == "fake"
        else model_encoder(model, args.dims, args.device, args.max_tokens, args.batch_size)
    )
    written = 0
    with open(args.out, "a", encoding="utf-8") as out:
        for batch in batches(pending, args.batch_size * 8):
            vectors = encode([text["text"] for text in batch])
            for text, vector in zip(batch, vectors, strict=True):
                if len(vector) != args.dims:
                    print(f"{text['tconst']}: {len(vector)} dimensões, não {args.dims}", file=sys.stderr)
                    return 1
                line = {
                    "tconst": text["tconst"],
                    "model": model,
                    "text_hash": text["text_hash"],
                    "vector": unit(vector),
                }
                out.write(json.dumps(line, separators=(",", ":")) + "\n")
            out.flush()
            os.fsync(out.fileno())
            written += len(batch)
            print(f"vetores {len(done) + written}/{len(done) + len(pending)}", file=sys.stderr)
    print(json.dumps({"model": model, "written": written, "skipped": len(done), "dims": args.dims}))
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="embeddings run: um vetor por filme de texts.jsonl")
    parser.add_argument("--texts", default="texts.jsonl", help="o texts.jsonl do prepare")
    parser.add_argument("--out", default="vectors.jsonl", help="onde acrescentar os vetores")
    parser.add_argument("--model", help="outro modelo que o de texts.jsonl ('fake': sem modelo)")
    parser.add_argument("--dims", type=int, default=1024)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--max-tokens", type=int, default=2048, help="o corte de cada texto")
    parser.add_argument("--device", help="cuda ou cpu (o padrão: cuda quando há)")
    parser.add_argument("--limit", type=int, help="só os N primeiros filmes (o teste de fumaça)")
    return run(parser.parse_args(argv))


if __name__ == "__main__":
    sys.exit(main())
