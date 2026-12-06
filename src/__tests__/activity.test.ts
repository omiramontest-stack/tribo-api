/**
 * Tests — historial de actividad (paginado, descripción, CSV).
 */
import { describe, it, expect, mock } from 'bun:test'
import { encodeActivityCursor, decodeActivityCursor } from '../domain/analytics/activityCursor.js'
import { describeActivity } from '../domain/analytics/activityDescription.js'
import { ListActivityUseCase } from '../application/analytics/useCases/ListActivityUseCase.js'
import { ACTIVITY_PAGE_SIZE_DEFAULT, ACTIVITY_PAGE_SIZE_MAX } from '../application/analytics/activityQuery.js'
import type { ActivityEntry } from '../domain/analytics/entities/ActivityEntry.js'

const entry = (over: Partial<ActivityEntry> = {}): ActivityEntry => ({
  id: 'e1',
  type: 'stamp_added',
  createdAt: '2026-12-06T18:30:00.000Z',
  walletId: 'w1',
  walletName: 'Café Café',
  passToken: 't1',
  customerFirstName: 'María',
  customerLastName: 'Serna',
  tierLevel: null,
  metadata: { currentStamps: 5, totalStamps: 8, completed: false },
  actor: { kind: 'member', email: 'ana@cafe.mx' },
  ...over,
})

describe('activity cursor', () => {
  it('round-trips and rejects garbage', () => {
    const cursor = { createdAt: new Date('2026-12-06T18:30:00.123Z'), id: 'abc' }
    expect(decodeActivityCursor(encodeActivityCursor(cursor))).toEqual(cursor)
    expect(decodeActivityCursor('not-a-cursor')).toBeNull()
    expect(decodeActivityCursor(Buffer.from('{"c":"nope","i":"x"}').toString('base64url'))).toBeNull()
    expect(decodeActivityCursor(undefined)).toBeNull()
  })
})

describe('describeActivity', () => {
  it('builds readable titles and details', () => {
    expect(describeActivity('stamp_added', { currentStamps: 5, totalStamps: 8, completed: false }))
      .toEqual({ title: 'Sello agregado', detail: '5/8 sellos' })
    expect(describeActivity('stamp_added', { currentStamps: 8, totalStamps: 8, completed: true }).title).toBe('Tarjeta de sellos completa')
    expect(describeActivity('cashback_added', { cashbackAmount: 4.5, purchaseAmount: 45 }).detail).toBe('+$4.50 · compra de $45.00')
    expect(describeActivity('link_sent', { channel: 'qr' }).detail).toBe('con QR')
    expect(describeActivity('link_sent', null).detail).toBe('por SMS')
    expect(describeActivity('wallet_upgraded', { from: 1, to: 2 }).detail).toBe('Nivel 1 → 2')
  })

  it('mentions an expiry renewal and tolerates missing metadata', () => {
    expect(describeActivity('stamp_added', {
      currentStamps: 2, totalStamps: 8, expiryExtended: { previousExpiresAt: '2026-09-16T00:00:00Z', expiresAt: '2027-03-06T18:00:00Z' },
    }).detail).toContain('vigencia renovada hasta')
    expect(describeActivity('points_added', null)).toEqual({ title: 'Puntos agregados', detail: null })
  })
})

describe('ListActivityUseCase', () => {
  function build(member = true) {
    const repo = { findPage: mock(async () => ({ items: [entry()], nextCursor: 'next' })) }
    const org = { isMember: mock(async () => member) }
    return { repo, list: new ListActivityUseCase(repo as never, org as never) }
  }
  const dto = { organizationId: 'org', adminId: 'a1', filters: {} }

  it('clamps the page size and adds the description', async () => {
    const { repo, list } = build()
    const result = await list.run({ ...dto, limit: ACTIVITY_PAGE_SIZE_MAX * 10 })
    expect(repo.findPage.mock.calls[0][3]).toBe(ACTIVITY_PAGE_SIZE_MAX)
    await list.run(dto)
    expect(repo.findPage.mock.calls[1][3]).toBe(ACTIVITY_PAGE_SIZE_DEFAULT)
    expect(result.items[0]).toMatchObject({ title: 'Sello agregado', detail: '5/8 sellos' })
    expect(result.nextCursor).toBe('next')
  })

  it('rejects non-members', async () => {
    await expect(build(false).list.run(dto)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

})
