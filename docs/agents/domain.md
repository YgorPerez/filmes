# Domain docs

This repo has a single context.

- **`GLOSSARY.md`** at the root: the domain vocabulary, in Portuguese, with each term's code name in brackets. The code name is used in identifiers, tests, messages and the MCP tool descriptions; a term missing from the glossary goes in before it becomes an identifier. It is not a feature list.
- **`docs/adr/`**: architecture decisions and why, in English. Amend an ADR in place when its decision changes.
- **`docs/decisions/<area>.md`**: the Owner's decisions about how the engine and the app behave, one file per area, indexed in `docs/decisions/README.md`. `finder-tv.md`, `sessions.md` and `catalog.md` are indexes of one file per topic.

## Consumer rules

- Before naming a domain concept, search `GLOSSARY.md` for it (120 KB, one entry per term) and use its term and code name.
- Before changing behaviour in an area, read that area's decisions file.
- Flag a change that contradicts an ADR or a recorded decision instead of overriding it silently.
