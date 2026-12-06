# Model tags come from Claude Code subagents, never from an API

A film with no Tag Genome row has no tone: the Clima and the Parecido cannot see it and a tag Veto cannot remove it. #388 measured that a model reading the plot recovers the genome's tags well enough to fill that gap, and the Dono decided on it in #389.

## Decision

- **No model runs inside the engine, and no model is called through an API.** The tags are written by Claude Code subagents (the Agent tool, model Sonnet) that read a film's English Wikipedia plot, or its TMDB overview when there is no plot, with the #388 rubric. `frontend/scripts/model-tags.ts` only prepares the inputs (`prepare`) and checks and merges the outputs (`merge`); the subagents run between the two. `rebuild` stays deterministic.
- **The dump lives in `config/model-tags.jsonl`**, one JSON object per line sorted by IMDb id, with the rubric version and the date of each film. It is not a download: `catalog:update` pins a gzipped copy in the catalog and its sha256 in `config/catalog-versions.json`, as for every other dump, and `rebuild` loads that copy into `tags_do_modelo`. A film with neither text is kept with no tags, so the next run does not try it again. A new rubric version is a new run over the same films.
- **A TV series is tagged like a film without a genome (#511).** The Tag Genome and MovieLens have no TV, so every show above the IMDb floor goes into the batch with the same rubric and the same numbers; its text is the show's English Wikipedia article plot or its TMDB tv overview. `prepare --kind show` makes a batch of shows only.
- **A film with a genome row ignores its model tags.** The dump may list a film that a later genome covers; the genome wins.
- **The numbers are in `[model_tags]` of `config/weights.toml`.** A tag with confidence from `min_confidence` pulls the Clima and counts in the Parecido as a genome relevance of `as_relevance`; only from `min_removal` does it remove a film. A model tag is never a Fato and never an Evidência line.

## Consequences

- Changing the rubric changes `MODEL_TAGS_RUBRIC` in the engine and `frontend/scripts/model-tags-rubric.md` together; the old records keep the version that wrote them.
- A maintainer who sees `model-tags.jsonl` in `config/` should not move it to the filmes-dados: it has no Pessoa's data and it is rebuilt from public texts.
