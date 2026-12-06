/**
 * Tests — QR de descarga del pase.
 *
 * El panel genera un link de un solo uso (`/dl/:token`) que se muestra como QR para que
 * el cliente descargue su pase sin WhatsApp/SMS, y consulta su estado para saber si ya
 * lo descargó, si expiró o si fue reemplazado por uno más nuevo.
 */
import { describe, it, expect, mock, beforeEach } from 'bun:test'
import { CreatePassDownloadLinkUseCase } from '../application/pass/useCases/CreatePassDownloadLinkUseCase.js'
import { GetPassDownloadLinkStatusUseCase } from '../application/pass/useCases/GetPassDownloadLinkStatusUseCase.js'
import { resolveDownloadLinkStatus } from '../domain/pass/downloadLinkStatus.js'
import { DOWNLOAD_LINK_TTL_MS } from '../application/pass/downloadLink.js'
import type { PassDownloadToken } from '../domain/pass/entities/PassDownloadToken.js'

const pass = { id: 'pass-1', token: 'ptok-1', walletId: 'w-1' }
const wallet = { id: 'w-1', organizationId: 'org-1' }

function inMemoryTokens() {
  const rows: PassDownloadToken[] = []
  return {
    rows,
    findByToken: mock(async (t: string) => rows.find(r => r.token === t) ?? null),
    findLatestByPassId: mock(async (passId: string) =>
      rows.filter(r => r.passId === passId).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || rows.indexOf(b) - rows.indexOf(a))[0] ?? null),
    save: mock(async (r: PassDownloadToken) => { rows.push({ ...r }) }),
    markUsed: mock(async (id: string) => { const r = rows.find(x => x.id === id); if (r) r.usedAt = new Date().toISOString() }),
    invalidatePending: mock(async (passId: string) => {
      for (const r of rows) if (r.passId === passId && !r.usedAt) r.usedAt = new Date().toISOString()
    }),
  }
}

function build({ member = true, orgId = 'org-1' } = {}) {
  const tokens = inMemoryTokens()
  const passRepo = { findByToken: mock(async (t: string) => (t === pass.token ? pass : null)) }
  const walletRepo = { findById: mock(async () => ({ ...wallet, organizationId: orgId })) }
  const orgRepo = { isMember: mock(async () => member) }
  const events = { save: mock(async () => {}) }
  const create = new CreatePassDownloadLinkUseCase(passRepo as never, walletRepo as never, orgRepo as never, events as never, tokens as never)
  const status = new GetPassDownloadLinkStatusUseCase(passRepo as never, walletRepo as never, orgRepo as never, tokens as never)
  return { tokens, events, create, status }
}

const dto = { token: pass.token, adminId: 'admin-1', organizationId: 'org-1' }

describe('CreatePassDownloadLinkUseCase', () => {
  beforeEach(() => { process.env.API_URL = 'https://api.tribo.test' })

  it('issues a short /dl link valid for 10 minutes and records the event', async () => {
    const { create, events } = build()
    const before = Date.now()
    const link = await create.run(dto)

    expect(link.token).toMatch(/^[A-Za-z0-9]{8}$/)
    expect(link.url).toBe(`https://api.tribo.test/dl/${link.token}`)
    expect(link.expiresInSeconds).toBe(600)
    const ttl = new Date(link.expiresAt).getTime() - before
    expect(ttl).toBeGreaterThan(DOWNLOAD_LINK_TTL_MS.qr - 2000)
    expect(ttl).toBeLessThanOrEqual(DOWNLOAD_LINK_TTL_MS.qr)
    expect(events.save).toHaveBeenCalledWith(expect.objectContaining({ type: 'link_sent', metadata: { channel: 'qr' } }))
  })

  it('regenerating invalidates the previous link', async () => {
    const { create, tokens } = build()
    const first = await create.run(dto)
    await create.run(dto)
    expect(tokens.rows.find(r => r.token === first.token)?.usedAt).not.toBeNull()
  })

  it('rejects passes from another organization or non-members', async () => {
    await expect(build({ orgId: 'org-2' }).create.run(dto)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(build({ member: false }).create.run(dto)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(build().create.run({ ...dto, token: 'nope' })).rejects.toMatchObject({ code: 'PASS_NOT_FOUND' })
  })
})

describe('GetPassDownloadLinkStatusUseCase', () => {
  it('pending → downloaded once Apple/Google redeem the token', async () => {
    const { create, status, tokens } = build()
    const link = await create.run(dto)
    expect((await status.run({ ...dto, linkToken: link.token })).status).toBe('pending')

    await tokens.markUsed(tokens.rows.at(-1)!.id)
    expect((await status.run({ ...dto, linkToken: link.token })).status).toBe('downloaded')
  })

  it('reports "replaced" (not "downloaded") when a newer link was generated', async () => {
    const { create, status } = build()
    const first = await create.run(dto)
    await new Promise(r => setTimeout(r, 2))
    await create.run(dto)
    expect((await status.run({ ...dto, linkToken: first.token })).status).toBe('replaced')
  })

  it('does not reveal links that belong to another pass', async () => {
    const { status, tokens } = build()
    tokens.rows.push({ id: 'x', passId: 'other', passToken: 'p2', token: 'OTHER123', expiresAt: new Date(Date.now() + 60_000).toISOString(), usedAt: null, createdAt: new Date().toISOString() })
    await expect(status.run({ ...dto, linkToken: 'OTHER123' })).rejects.toMatchObject({ code: 'LINK_NOT_FOUND', statusCode: 404 })
  })
})

describe('resolveDownloadLinkStatus', () => {
  const now = new Date('2026-12-06T12:00:00Z')
  const link = { id: 'a', expiresAt: '2026-12-06T12:05:00Z', usedAt: null }

  it('classifies every state', () => {
    expect(resolveDownloadLinkStatus(link, 'a', now)).toBe('pending')
    expect(resolveDownloadLinkStatus({ ...link, usedAt: '2026-12-06T12:01:00Z' }, 'a', now)).toBe('downloaded')
    expect(resolveDownloadLinkStatus({ ...link, expiresAt: '2026-12-06T11:59:00Z' }, 'a', now)).toBe('expired')
    expect(resolveDownloadLinkStatus(link, 'b', now)).toBe('replaced')
  })
})
