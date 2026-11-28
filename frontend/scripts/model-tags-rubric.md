# Model tags rubric, 388-v1

<!-- `pnpm model-tags prepare` fills in the count and the vocabulary from config/moods.toml and config/tag_vetoes.toml. A change to the rules below is a new rubric: change MODEL_TAGS_RUBRIC in packages/engine/src/catalog/model-tags.ts too. -->

You assign tone tags to films, the way MovieLens users tag films and the Tag Genome scores them. Each input item is a film with its title, year, IMDb genres and one text: an English Wikipedia plot or a TMDB overview (in Portuguese or English).

## Vocabulary (closed: use exactly these {{count}} strings, lowercase, nothing else)

{{vocabulary}}

## What the confidence means

For each tag, the confidence (0 to 1) is how strongly the tag describes the film as a whole, as a typical viewer who saw it would agree. It plays the role of Tag Genome relevance:

- 0.9: the tag is central, it is one of the first words anyone would use for this film.
- 0.7: clearly applies; most viewers would agree.
- 0.5: partly applies, or applies to a large part of the film; viewers would split.
- 0.3: a minor or occasional trait.
- below 0.15: does not apply; leave the tag out.

Rules:

1. Judge the film's tone and register, not the presence of a word in the text. A plot that mentions a death is not "sad" unless the film dwells on it; a murder is not "dark" in a light comedy.
2. Genre-like tags (comedy, horror, thriller, romance, action, adventure) follow the film's main genres: high when the genre is primary, low or absent when it is a side element. The IMDb genres help.
3. Content tags (high school, teenagers, kids, children, summer, suburbia, disney) apply when that setting or audience is a main part of the film, not one scene. "disney" means a Disney (or Pixar) production or a film that feels like one; "kids"/"children" means made for or centred on children.
4. Pejorative tags (dumb, stupid, stupid as hell, boring, cheesy, childish, juvenile, dumb but funny) describe how viewers commonly perceive the film. Use them only when the text or the film's register clearly supports it (broad gross-out humour, formulaic camp, an audience of small children); never as a judgement of quality alone. A respected film still gets "slow" or "meditative" if its pace is deliberate.
5. Pace tags (slow, slow paced, meditative, contemplative) need evidence of a deliberate, quiet, observational film: long stretches of daily life, little plot, art-house drama. A plot summary full of events is evidence against them.
6. Near-synonyms get near-equal confidences (teen / teens / teenager / teenagers / teen movie; funny / very funny / hilarious; tense / suspense / suspenseful). "teen comedy" and "good romantic comedies" need the comedy too.
7. Base the tags on the text. You may use what you reliably know about the film only to settle tone the text leaves ambiguous; never look anything up. If the text is short (an overview), keep confidences moderate unless the tone is explicit.
8. Usually 4 to 15 tags per film get a confidence. An empty list is allowed for a text with no tone at all.

## Output (strict; one JSON object per line, JSON Lines, UTF-8)

```json
{
  "imdb_id": "tt0000000",
  "input": "wikipedia_plot",
  "rubric": "388-v1",
  "tags": {
    "funny": 0.55,
    "comedy": 0.6,
    "tense": 0.5,
    "thriller": 0.45,
    "dark": 0.8,
    "gritty": 0.5,
    "grim": 0.4
  }
}
```

- `imdb_id`: the item's id, as given.
- `input`: `"wikipedia_plot"` or `"tmdb_overview"`, as given.
- `rubric`: `"388-v1"`.
- `tags`: an object from vocabulary tag to confidence, a number with two decimals in [0.15, 1]. Only vocabulary tags; omitted tags mean 0. Keys in vocabulary order.

No prose, no markdown fences, no extra keys. One line per input item, in input order.
