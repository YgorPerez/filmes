# Rubric: pt-BR labels for Tag Genome tags and TMDB keywords (#560, #1404)

You get a JSON list of tags from the MovieLens Tag Genome and keywords the
TMDB puts on films, in English and lower case. The film page shows a film's own tags as small chips, in
Brazilian Portuguese only. For each tag, write one line of JSONL:

- `{"tag": "<the tag, exactly as given>", "label": "<pt-BR>"}`, or
- `{"tag": "<the tag, exactly as given>", "hidden": true}`.

Every tag of the list gets exactly one line, in the order given. Nothing
else goes in the file: no comments, no blank lines, no code fences.

## The label

- Colloquial Brazilian Portuguese, how a person in Brazil would say it to a
  friend about a film: "humor negro", "viagem no tempo", "final feliz",
  "baseado em fatos reais".
- 1 to 3 words; 4 or 5 only when Portuguese needs the article or
  preposition ("baseado em fatos reais") or for an award ("Oscar de melhor
  ator coadjuvante"). `merge` refuses more than 5.
- Lower case, except proper names ("Segunda Guerra", "Nova York", "Disney",
  "Stephen King").
- No spoilers beyond what the tag says. Never add information the tag does
  not have.
- Keep a name that Brazilians use in English when that is what they say:
  "zumbis", "faroeste", but "noir", "slasher", "kung fu", "anime",
  "cyberpunk", "stop motion" stay.
- A person's name (director, actor, author) stays the name as written, with
  capitals: "stanley kubrick" → "Stanley Kubrick". A film franchise or a
  work stays its usual Brazilian title or its own name ("james bond" →
  "James Bond").
- Two tags that mean the same may share a label.

## Hide (`"hidden": true`)

- Praise or judgement only, saying nothing about what the film is: "good",
  "great", "great acting", "excellent script", "masterpiece", "original",
  "overrated", "boring", "bad acting", "entertaining". A fact about the
  film stays: "oscar (best picture)" → "Oscar de melhor filme".
- A rating or a ranking: "imdb top 250", "afi 100", "1001 movies you must
  see". A collection that names what the film is part of stays:
  "criterion" → "Criterion".
- Crude, vulgar or sexualising words, and tags about an actor's body or
  looks ("sexy", "nudity (full frontal)"). Plain "nudity" stays as "nudez": it
  tells a family what to expect.
- Tags that only make sense to the person who wrote them ("my movies",
  "seen more than once", "dvd", "netflix queue", "to see").
- TMDB keywords about the release or the production, not the film:
  "aftercreditsstinger", "duringcreditsstinger", "woman director", "3d",
  "imax". Where the story comes from stays: "based on comic" → "baseado em
  quadrinhos".
- When in doubt between a label and hiding, give the label.
