// The schema's version, which a rebuild stamps in the database's
// `user_version` and `Sqlite` checks on every open (#258). It changes with
// any change to `schema/**/*.sql`: when a test says it no longer matches
// `schemaHash()`, put the number it gives here. The database on the VPS
// needs a migration in migrations.ts or `pnpm db:publish --build`.

export const SCHEMA_VERSION = 144262024
