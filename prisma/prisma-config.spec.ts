import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { suiteMigrationEnv } from '../test/integration/support/env.js'

// The real Prisma CLI over prisma.config.ts, from an empty folder, so the .env
// of the developer is never read. No URL here leads to a database: port 1 of
// this machine refuses the connection.
const LOCAL = 'postgresql://dev:local-secret@127.0.0.1:1/fake_local'
const PROD = 'postgresql://owner:prod-secret@127.0.0.1:1/fake_prod'

describe('prisma.config.ts, through the Prisma CLI', () => {
  let folder: string

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'prisma-config-'))
  })
  afterEach(() => rm(folder, { recursive: true, force: true }))

  function run(bin: 'prisma' | 'tsx', args: string[], env: Record<string, string>) {
    return new Promise<{ code: number; output: string }>((done) => {
      execFile(
        resolve('node_modules/.bin', bin),
        args,
        {
          cwd: folder,
          env: { PATH: process.env.PATH, HOME: folder, CHECKPOINT_DISABLE: '1', ...env },
        },
        (error, stdout, stderr) =>
          done({ code: error === null ? 0 : Number(error.code), output: stdout + stderr }),
      )
    })
  }
  const prisma = (command: string, env: Record<string, string>) =>
    run('prisma', [...command.split(' '), '--config', resolve('prisma.config.ts')], {
      DATABASE_URL: LOCAL,
      DATABASE_URL_PROD: PROD,
      ...env,
    })

  it('sends a command to DATABASE_URL without the flag, and to DATABASE_URL_PROD with prod', async () => {
    const [plain, prod] = await Promise.all([
      prisma('migrate status', {}),
      prisma('migrate status', { DB_TARGET: 'prod' }),
    ])

    expect(plain.output).toContain('"fake_local"')
    expect(plain.output).not.toMatch(/DB_TARGET|injected env/)
    expect(prod.output).toContain('DB_TARGET=prod: 127.0.0.1:1, banco fake_prod')
    expect(prod.output).toContain('"fake_prod"')
    expect(prod.output).not.toMatch(/fake_local|secret|owner/)
  })

  it('stops the commands blocked in prod before any connection', async () => {
    const results = await Promise.all(
      ['migrate dev', 'migrate reset --force', 'db push', 'db seed'].map((command) =>
        prisma(command, { DB_TARGET: 'prod' }),
      ),
    )

    for (const { code, output } of results) {
      expect(code).toBe(1)
      expect(output).toContain('bloqueado com DB_TARGET=prod')
      expect(output).not.toMatch(/P1001|secret/)
    }
  })

  it('refuses prod without DATABASE_URL_PROD, and the flag written in the .env', async () => {
    const empty = await prisma('migrate status', { DB_TARGET: 'prod', DATABASE_URL_PROD: '' })
    await writeFile(join(folder, '.env'), 'DB_TARGET=prod\n')
    const inFile = await prisma('migrate status', {})

    expect(empty).toMatchObject({
      code: 1,
      output: expect.stringContaining('DATABASE_URL_PROD está vazia'),
    })
    expect(inFile).toMatchObject({
      code: 1,
      output: expect.stringContaining('não pode ficar no .env'),
    })
    expect(empty.output + inFile.output).not.toMatch(/P1001|secret/)
  })

  it('migrates the test database of the integration suite, even with prod in the shell', async () => {
    const shell = { DB_TARGET: 'prod', DATABASE_URL_PROD: PROD, DATABASE_URL: LOCAL }
    const testUrl = 'postgresql://dev:local-secret@127.0.0.1:1/fake_test'

    const { output } = await prisma('migrate deploy', suiteMigrationEnv(testUrl, shell))

    expect(output).toContain('"fake_test"')
    expect(output).not.toMatch(/fake_prod|fake_local/)
  })

  it('refuses the seed run by hand with prod', async () => {
    const seed = await run('tsx', [resolve('prisma/seed.ts')], {
      DATABASE_URL: LOCAL,
      DB_TARGET: 'prod',
    })

    expect(seed.code).toBe(1)
    expect(seed.output).toContain('bloqueado com DB_TARGET=prod')
    expect(seed.output).not.toMatch(/ECONNREFUSED|secret/)
  })
})
