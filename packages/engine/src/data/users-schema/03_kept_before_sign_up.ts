// Which accounts are of a Dono of before sign-up (#815): their first login
// kept the Pessoas of before sign-up, and a Pessoa only they (and no
// sign-up account) have Acesso to is still one of those, so the next such
// Dono keeps her too, and never a sign-up account's Pessoa. Before #516 only
// those accounts had a `keeper` row, which marks the ones that are there.

export const keptBeforeSignUp = `
ALTER TABLE accounts ADD COLUMN before_sign_up INTEGER NOT NULL DEFAULT 0
  CHECK (before_sign_up IN (0, 1));
UPDATE accounts SET before_sign_up = 1
  WHERE id IN (SELECT account FROM person_access WHERE role = 'keeper');
`
