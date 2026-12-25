import { config } from 'dotenv'
import { defineConfig } from 'prisma/config'
import { resolvePrismaDatabase } from './prisma/db-target.js'

const { parsed: envFile = {} } = config({ quiet: true })
const { url, announcement } = resolvePrismaDatabase({
  env: process.env,
  envFile,
  args: process.argv.slice(2),
})
// On stderr, so the SQL of `migrate diff --script` stays clean.
if (announcement) console.error(announcement)

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    // Empty is fine for `prisma generate` and `prisma validate`, which run without a database (CI, postinstall).
    url,
    // Only needed by `migrate diff --from-migrations` (CI drift check).
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
})
