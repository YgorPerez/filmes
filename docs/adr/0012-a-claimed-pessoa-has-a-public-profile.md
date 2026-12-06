# A claimed Pessoa has a public profile

Until now nothing in filmes was public: the Session link shows the films of one evening and no one's taste (#180), and `PRODUCT.md` kept "rede social" and "cadastro aberto" out of scope. Map #459 adds Letterboxd-style social features on top of the open sign-up of map #458 (ADR 0010, on spec/458): a public profile, a diary with written reviews, lists, follows, a feed, hearts and comments, and moderation. The store holds the private taste of Pessoas who never signed up, written by someone else, so the line between public and private has to be one rule, written once.

## Decision

- **Only a claimed Pessoa is public.** A Pessoa with a `self` account (#497, #516), whether she signed up or claimed an existing Pessoa, has a Perfil at `/u/<slug>`, public by default. She can turn it off on Meu gosto (`profile.public: false`); a turned-off Perfil is seen only by her, and nobody can follow her. A guest of the Session link, a kid and any Pessoa without an account are never public, whatever a keeper does.
- **What a Perfil shows:** the name, the member-since date, the Diário entries and Listas she marked public, whom she follows and who follows her. **What it never shows:** the e-mail, Vetos, Relatos (hers about others and others' about her), Ajustes, Declarados, Sessions and their Presentes, Nota prevista, and Notas that came from an Import. A Nota is public only as part of a public Diário entry she wrote.
- **One predicate guards every social read**: `canSee(viewer, item)` in `packages/engine/src/social/visibility.ts` (#591). It combines the owner's profile switch, the item's own public flag, Bloqueios and the Oculto mark. No page, MCP tool, Feed query or export reads a social table without it.
- **A Diário entry is also a Já visto** with the Fonte `diário`, and its Nota is a Nota like the rating screen's: it feeds the engine the same way. Editing or removing the entry edits or removes that Fato. The Resenha text is not Evidência. Listas are not Evidência either.
- **Follow is one-way and needs no approval**, and only a public Perfil can be followed. The Feed has only the public Diário entries and Listas of the Pessoas one follows; Import Notas and Session data never enter it.
- **Social data is documents in the `DataStore`**, one codec per kind under its own prefix (`diary/`, `lists/`, `follows/`, `hearts/`, `comments/`, `blocks/`, `moderation/flags/`), as ADR 0010 requires for any new kind. `rebuild` and the start-up reload load them into derived tables, which the Feed and "Amigos que viram" query. The author of each document is the account's `self` Pessoa, never a keeper speaking for her.
- **Public pages are `noindex`.** A public Perfil is reached by its link and from the Pessoas who follow it, not from a search engine.
- **Moderation.** A Bloqueio works both ways: neither Pessoa sees the other's Perfil, Diário, Listas or comments, and neither can follow, heart or comment on the other; blocking removes the follows between them. A Denúncia goes to the admins. An admin can mark any item Oculto: it disappears for everyone except its author, who sees it with a notice, and the admins.
- **LGPD.** "Baixar meus dados" builds a ZIP of everything the account can call hers, from a registry of path prefixes per kind, so the kinds of other maps join it without touching the export (#605); the ZIP has a versioned manifest because #642 restores from it. Deleting the account waits on the research of #590 (nightly backups, the git history of filmes-dados); in Sessions that other accounts still see, the deleted Presente shows as "Pessoa excluída" (#606).

## Why

A Pessoa who never signed up did not agree to anything public, and most of what the store knows about her was said by a Dono, not by her. Tying visibility to the `self` claim makes consent the switch: only the person herself can make her own page exist. The Feed and the Perfil carry only what she wrote on purpose for others (Diário and Listas) because Import Notas, Declarados and Sessions were given to the recommender, not to an audience. One predicate in the engine, instead of checks in each page, keeps a new screen or MCP tool from leaking by forgetting a check. `noindex` keeps a hobby site with real names out of search results while still letting friends share a link.

## Consequences

- A test of any social read checks a private Perfil, a Bloqueio and an Oculto item against `canSee`, through the engine seam.
- The glossary names avoid the existing words: Resenha [`writeup`] is not the Tipo `review`, Curtida [`heart`] is not the `like` reaction, Comentário público [`PublicComment`] is not the Session `comment`, Denúncia [`flag`] is not the Relato (`report`), Lista [`FilmList`] is neither the Watchlist nor a Lista curada.
- The Session link still exposes no taste: Sessions and Presentes stay private even when every Presente has a public Perfil.
- A maintainer who wants to show a Pessoa's imported Notas or Sessions on her Perfil is reopening this decision, not adding a feature.
