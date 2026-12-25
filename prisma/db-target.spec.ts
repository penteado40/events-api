import { describe, expect, it } from 'vitest'
import { assertSeedAllowed, resolvePrismaDatabase } from './db-target.js'

const LOCAL = 'postgresql://dev:local-secret@localhost:5432/events_local'
const PROD = 'postgresql://owner:prod-secret@db.example.test/events_prod?sslmode=require'
const DEPLOY = ['migrate', 'deploy']

/** The database of a Prisma command, with both URLs set and the flag given in the shell. */
function resolve(
  target: string | undefined,
  {
    env = {},
    file = {},
    args = DEPLOY,
  }: Partial<Record<'env' | 'file', object>> & { args?: string[] } = {},
) {
  return resolvePrismaDatabase({
    env: { DATABASE_URL: LOCAL, DATABASE_URL_PROD: PROD, DB_TARGET: target, ...env },
    envFile: { ...file },
    args,
  })
}

describe('resolvePrismaDatabase', () => {
  it('uses DATABASE_URL without the flag, announcing nothing', () => {
    expect(resolve(undefined)).toEqual({ url: LOCAL, announcement: null })
    expect(resolve('')).toEqual({ url: LOCAL, announcement: null })
  })

  it('stays usable without any database and without the flag, as in the CI and the postinstall', () => {
    expect(resolve(undefined, { env: { DATABASE_URL: undefined } }).url).toBe('')
  })

  it('uses DATABASE_URL with local, and DATABASE_URL_PROD with prod', () => {
    expect(resolve('local').url).toBe(LOCAL)
    expect(resolve('prod').url).toBe(PROD)
  })

  it('announces the host and the database of the target, never the user, the password or the query', () => {
    expect(resolve('local').announcement).toBe(
      'DB_TARGET=local: localhost:5432, banco events_local',
    )
    expect(resolve('prod').announcement).toBe('DB_TARGET=prod: db.example.test, banco events_prod')
  })

  it.each(['production', 'PROD', 'dev', ' prod'])('refuses the value %j', (value) => {
    expect(() => resolve(value)).toThrow('DB_TARGET aceita só local ou prod')
  })

  it.each([undefined, '', '  '])(
    'refuses prod with DATABASE_URL_PROD as %j, never falling back to DATABASE_URL',
    (url) => {
      expect(() => resolve('prod', { env: { DATABASE_URL_PROD: url } })).toThrow(
        'DATABASE_URL_PROD está vazia',
      )
    },
  )

  // An unencoded character in the password moves the host: announced, it would show pieces of it.
  it.each([
    'prod-secret',
    'owner://prod-secret',
    'postgresql://owner:12/prod-secret@db.example.test/events',
    'postgresql://owner:/prod-secret@db.example.test/events',
    'postgresql://owner:12?prod-secret@db.example.test/events',
    'postgresql://owner:12#prod-secret@db.example.test/events',
    'postgresql://owner:prod-secret@db.example.test',
    'postgresql://owner:prod-secret@db.example.test/a/b',
  ])('refuses %j, showing nothing of it', (url) => {
    let message = ''
    try {
      resolve('prod', { env: { DATABASE_URL_PROD: url } })
    } catch (error) {
      message = String(error)
    }
    expect(message).toContain('DATABASE_URL_PROD não é uma URL válida')
    expect(message).not.toMatch(/secret|owner|12/)
  })

  it.each([[['db', 'pull', '--url', PROD]], [['studio', `--url=${PROD}`]]])(
    'refuses --url with the flag, as the target announced would not be the one used',
    (args) => {
      expect(() => resolve('local', { args })).toThrow('DB_TARGET não combina com --url')
      expect(resolve(undefined, { args }).url).toBe(LOCAL)
    },
  )

  it.each(['prod', 'local'])('refuses the flag written in the .env file, as %s', (value) => {
    expect(() => resolve(value, { file: { DB_TARGET: value } })).toThrow(
      'DB_TARGET não pode ficar no .env',
    )
    expect(() => resolve('local', { file: { DB_TARGET: value } })).toThrow(
      'DB_TARGET não pode ficar no .env',
    )
  })

  const BLOCKED = [
    ['migrate', 'dev', '--name', 'x'],
    ['migrate', 'reset', '--force'],
    ['db', 'push'],
    ['db', 'seed'],
    ['--config', 'prisma.config.ts', 'migrate', 'dev'],
    ['migrate', '--config', 'prisma.config.ts', 'reset'],
  ]
  it.each(BLOCKED.map((args) => [args.join(' '), args] as const))(
    'blocks prod in: %s',
    (_, args) => {
      expect(() => resolve('prod', { args })).toThrow('bloqueado com DB_TARGET=prod')
      expect(resolve('local', { args }).url).toBe(LOCAL)
      expect(resolve(undefined, { args }).url).toBe(LOCAL)
    },
  )

  it.each([
    [['migrate', 'deploy']],
    [['migrate', 'status']],
    [['migrate', 'diff', '--exit-code']],
    [['validate']],
  ])('lets prod run %j', (args) => {
    expect(resolve('prod', { args }).url).toBe(PROD)
  })
})

describe('assertSeedAllowed', () => {
  it('refuses the seed with prod, run by hand too, and lets it run otherwise', () => {
    expect(() => assertSeedAllowed({ DB_TARGET: 'prod' })).toThrow('bloqueado com DB_TARGET=prod')
    expect(() => assertSeedAllowed({ DB_TARGET: 'local' })).not.toThrow()
    expect(() => assertSeedAllowed({})).not.toThrow()
    expect(() => assertSeedAllowed({ DB_TARGET: 'production' })).toThrow(
      'DB_TARGET aceita só local ou prod',
    )
  })
})
