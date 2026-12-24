/** Loads `.env` when present (CI passes the variables directly). */
export function loadTestEnv(): { databaseUrl: string } {
  try {
    process.loadEnvFile('.env')
  } catch {
    // no .env: rely on the environment
  }
  const databaseUrl = process.env.DATABASE_URL_TEST
  if (!databaseUrl) throw new Error('DATABASE_URL_TEST não definida (veja .env.example)')
  return { databaseUrl }
}

/**
 * The environment of the `migrate deploy` that prepares the test database.
 * DB_TARGET is emptied, whatever the shell has: with `prod` in it, Prisma would
 * ignore this URL and migrate production.
 */
export function suiteMigrationEnv<Env extends NodeJS.ProcessEnv>(databaseUrl: string, shell: Env) {
  return { ...shell, DATABASE_URL: databaseUrl, DB_TARGET: '' }
}
