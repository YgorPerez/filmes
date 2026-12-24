export const authDatabasePath = (env: NodeJS.ProcessEnv = process.env) =>
  env.AUTH_DATABASE_PATH?.trim() || '/data/auth.sqlite'
