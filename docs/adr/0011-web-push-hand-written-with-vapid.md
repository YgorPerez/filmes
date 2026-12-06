# Web push hand-written with VAPID; Avisos sent by an in-app fiber

Map #457 makes the app an installable PWA and sends Avisos (push notifications) to the Pessoas who opt in. The first is the Lembrete: the day after a Session, each Presente who has not reacted gets "Como foi <filme>?", which opens the one-tap Como foi page. A push needs three things: the message encrypted for the browser's keys, a signature that identifies us to the push service, and something that decides each day who gets what.

## Decision

- **Our own code encrypts and signs, with `node:crypto` only.** `frontend/src/platform/web-push.ts` (#577) encrypts each message with aes128gcm (RFC 8291 over RFC 8188, one 4096-byte record) for the browser's `p256dh` and `auth` keys, and signs a VAPID JWT (RFC 8292, ES256) with `aud` the push service's origin, `sub` the site's own address (`APP_ORIGIN`) and a 12-hour life. There is no `web-push` package. `sendPush` returns `sent`, `gone` (404 or 410: the browser dropped the subscription, and the caller deletes it) or `failed`.
- **One VAPID key, made once on the VPS.** `FILMES_VAPID_CHAVE` is a base64 PKCS#8 P-256 private key that `prepare-vps.sh` generates into `/opt/filmes/app.env` when it is missing, and never prints or replaces. The public key is served at `GET /avisos/chave`, which the browser passes to `pushManager.subscribe`; without a key the route is a 404 and no Aviso goes out.
- **Inscrições de aviso are user data.** Each Pessoa's browsers live in filmes-dados as `push/<slug>.json`, through the engine's `DataStore` (#463), one entry per push endpoint with the Aviso kinds it accepts (#578). An endpoint belongs to one Pessoa at a time. The VPS is still the only writer (ADR 0005): a Presente without an account who opts in from the Session link is written as the Session's Dono, like the link's other writes (#583).
- **The engine decides who is due; the app sends.** Each Aviso kind is a file in `packages/engine/src/notifications/kinds/`, listed in `kinds/index.ts`, with a `due(today)` that lists the Avisos due and the Session field that remembers who got one (`reminded:` for the Lembrete, #580). The engine knows nothing of push, HTTP or URLs: an Aviso carries a `target` (`quickReaction` or `tell`), and the sender builds the link.
- **An in-app scheduled fiber sends them**, once a day at 12:00 America/Sao_Paulo, like the nightly backup of #480: no cron on the VPS, no second container (#584). It marks the Aviso as sent in the Session file before it pushes, so the two containers of a blue-green swap (ADR 0006) never send the same one twice; a lost push is not retried, which is the lesser harm for a reminder.

## Why

The same reasoning as the hand-written OAuth server (ADR 0007). Web push is two short RFCs over primitives `node:crypto` already has (ECDH on P-256, HKDF, AES-128-GCM, ES256 signatures): about 200 lines, tested against RFC 8291's own example. The `web-push` package carries its own dependency tree, a legacy `aesgcm` path and GCM support filmes will never use, and it would be the only reason to trust a new supplier with the key that signs every Aviso.

Keeping the Inscrições in filmes-dados, not in `auth.sqlite`, puts them with the rest of what a Pessoa chose: they are versioned and restored with the rest of filmes-dados, and the engine reads them through the same `DataStore` as everything else. A scheduled fiber in the app reuses the engine already loaded and the deploy that already runs; a system cron would need a second entry point and its own copy of the environment.

## Consequences

- Losing or replacing `FILMES_VAPID_CHAVE` orphans every browser's Inscrição: each Pessoa has to turn Avisos on again. `prepare-vps.sh` never overwrites it, and a new VPS needs the old key copied over before the first deploy.
- The crypto is ours to keep correct. `web-push.test.ts` checks the encryption against RFC 8291's example, the JWT's claims and signature, and each result of `sendPush`. A push service that changes its rules shows up as `failed` in the sender's log, not as an exception.
- A new Aviso kind (the Session invite of #585, the Casa and social kinds of maps #456 and #459) is a new file in `notifications/kinds/` and a target the sender knows how to link; neither the push code nor the fiber changes.
- Avisos are pt-BR only, and only to Pessoas who opted in, per browser. Nothing is sent by e-mail or SMS.
