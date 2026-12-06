// The Links de reivindicação (#521, ADR 0010): a keeper hands a Pessoa with
// no Conta over to whoever opens the link and signs in. Only the token's
// hash is kept; a link is good once, until `expires_on` (excluded), and
// while not revoked. `account` is the keeper's Conta that made it (null for
// a script).

export const claimLinks = `
CREATE TABLE claim_links (
  token_hash TEXT PRIMARY KEY,
  person TEXT NOT NULL,
  account TEXT,
  created_on TEXT NOT NULL,
  expires_on TEXT NOT NULL,
  used_on TEXT,
  revoked_on TEXT
) STRICT;
CREATE INDEX claim_links_person ON claim_links (person);
`
