# The redesign builds a new design system beside the old one

Map #985 redesigns the app's navigation and screens. The current visual world, "Locadora de bairro" (chosen in #142 among the three prototypes of #141), was built around the Cartaz: black VHS cases, price stickers, a shelf label and a hand-written font. It does not stretch to the screens the map adds (Explorar with three-state filters, Amigos, a bottom tab bar), and several screens drifted from it. #986 designs the system the redesign is built with, before any screen moves.

## Decision

- **A new world, "Sala de cinema"**, recorded in `DESIGN.md`. The cinema room gives three decisions and nothing more: filter chips are seats (free, mine = included, taken = excluded), the velvet red marks what the user chose or will do and the aisle-light amber marks what the app thinks of a film, and the room's lights dim behind a rising sheet. One family, Archivo (variable in weight and width), carries the hierarchy by width. Flat, no shadows, no spinners: loading takes the shape of the piece.
- **The code lives in `frontend/src/ui/ds/`**, one piece per file with its story under "Design system" in Storybook, and its tokens in `ds/tokens.css`, a second Tailwind theme beside `ui/tokens.css`. The new names (`canvas`, `raised`, `fg`, `brand`, `mark`...) do not collide with the old (`ground`, `surface`, `ink`, `sticker-*`...), so both themes load together.
- **Screens move ticket by ticket.** A screen ticket of map #985 rebuilds its screen from `ds/` pieces and stops importing the old ones. The old world's description moves to `docs/design/locadora-de-bairro.md`, which still governs the screens that have not moved; a code comment that cites "DESIGN.md" for Rubik, stickers or the shelf label means that file. When the last screen moves, the old theme, its pieces in `ui/kit/` and that file go.
- **The filter state is data, apart from the screen** (`ds/filter-state.ts`): each value is `include`, `exclude` or absent, one tap cycles them, and a group can be cleared. The engine's filters (Galeria, Painel) map onto it in their own tickets.
- **The owner approves before the screens.** The system is shown as Storybook stories and a phone preview; no screen ticket starts until the owner approves it on #986.

## Why

Building the redesign on the old tokens would have meant either renaming them under live screens (a large, risky change that touches every file in `ui/`) or bending each new screen to stickers and cases that do not fit it. A second namespace costs some CSS for a while and lets each screen ticket be small, reviewable and reversible. The direction was picked for a first-time user: a bottom tab bar, a native select, a filter sheet that says the result count before it applies, and a three-state chip whose states are told by shape and words, not by colour alone. Alternatives considered and set aside are in the PR of #986 (a ticket-stub world, a vertical video feed, airport wayfinding).

## Consequences

- Two themes load until the migration ends; `ds/` pieces must not import from `ui/kit/` or the old tokens, and old pieces must not import from `ds/`.
- The lint rules that guard the old world (no shadow, hand-drawn icons, colours only from tokens, no arbitrary values) apply to `ds/` as they are.
- A screen ticket that needs a piece the system lacks adds it to `ds/` with its story, and to `DESIGN.md`, in the same PR.
