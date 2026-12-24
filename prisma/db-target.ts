const BLOCKED_IN_PROD = [
  ['migrate', 'dev'],
  ['migrate', 'reset'],
  ['db', 'push'],
  ['db', 'seed'],
] as const

type Env = Readonly<Record<string, string | undefined>>

/**
 * The database a Prisma command runs against. DB_TARGET is given in the shell,
 * for that command only: `local`, the default, is DATABASE_URL; `prod` is
 * DATABASE_URL_PROD, with no fallback. Only prisma.config.ts reads it: the API,
 * the tests and create-super-admin always use their own URL.
 */
export function resolvePrismaDatabase(input: {
  env: Env
  /** What the .env file holds: the flag is refused there, so no one stays in prod by accident. */
  envFile: Env
  /** The arguments of the Prisma CLI. */
  args: readonly string[]
}): { url: string; announcement: string | null } {
  const { env, envFile, args } = input
  if (envFile.DB_TARGET !== undefined) {
    throw new Error('DB_TARGET não pode ficar no .env: passe só na hora do comando.')
  }
  const target = targetOf(env)
  if (target === null) return { url: env.DATABASE_URL ?? '', announcement: null }
  if (target === 'prod') {
    // Anywhere among the arguments, as options may come between them.
    const blocked = BLOCKED_IN_PROD.find((words) => words.every((word) => args.includes(word)))
    if (blocked) throw blockedInProd(`prisma ${blocked.join(' ')}`)
  }
  // It would win over the URL resolved here, and the target announced would be a lie.
  if (args.some((arg) => arg === '--url' || arg.startsWith('--url='))) {
    throw new Error('DB_TARGET não combina com --url: use um ou o outro.')
  }
  const name = target === 'prod' ? 'DATABASE_URL_PROD' : 'DATABASE_URL'
  const url = env[name]?.trim()
  if (!url) throw new Error(`${name} está vazia: defina-a para usar DB_TARGET=${target}.`)
  return { url, announcement: `DB_TARGET=${target}: ${describe(url, name)}` }
}

/** The seed reads DATABASE_URL by itself: run by hand with prod, it is refused too. */
export function assertSeedAllowed(env: Env): void {
  if (targetOf(env) === 'prod') throw blockedInProd('O seed')
}

/** The flag as given in the shell; null when it is not, or is empty. */
function targetOf(env: Env): 'local' | 'prod' | null {
  const target = env.DB_TARGET
  if (!target) return null
  if (target !== 'local' && target !== 'prod') {
    throw new Error('DB_TARGET aceita só local ou prod.')
  }
  return target
}

function blockedInProd(what: string): Error {
  return new Error(`${what} é bloqueado com DB_TARGET=prod.`)
}

/**
 * The host and the database only: never the user, the password or the whole
 * URL. A password with an unencoded `/`, `?` or `#` still parses, with pieces of
 * it as the host or the database: anything but the plain shape is refused,
 * without showing it (`URL.parse`, as the error of `new URL` shows its input).
 */
function describe(url: string, name: string): string {
  const parsed = URL.parse(url)
  const plain =
    parsed !== null &&
    ['postgres:', 'postgresql:'].includes(parsed.protocol) &&
    parsed.username !== '' &&
    parsed.hostname !== '' &&
    /^\/[^/@]+$/.test(parsed.pathname) &&
    !`${parsed.search}${parsed.hash}`.includes('@')
  if (!plain) {
    throw new Error(
      `${name} não é uma URL válida do Postgres (na senha, codifique caracteres como / ? # @).`,
    )
  }
  return `${parsed.host}, banco ${parsed.pathname.slice(1)}`
}
