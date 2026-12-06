/**
 * Tests — caducidad que no bloquea y búsqueda de pases.
 *
 * - Una visita sobre un pase de lealtad caducado lo reactiva (now + expiresInDays) y la
 *   respuesta lo indica para que el panel avise al negocio.
 * - Membresías, paquetes, gift cards y cupones conservan su vigencia pactada.
 * - La búsqueda ignora acentos y mayúsculas y acepta nombre completo en cualquier orden.
 */
import { describe, it, expect, mock } from 'bun:test'
import { extendExpiredPass, isPassExpired } from '../domain/pass/passExpiry.js'
import { escapeLike, passSearchTerms } from '../domain/pass/passSearch.js'
import type { PassData } from '../domain/pass/entities/PassData.js'
import { DEFAULT_WALLET_SETTINGS } from '../domain/wallet/entities/WalletSettings.js'
import type { WalletRules } from '../domain/wallet/entities/WalletRules.js'

// mock.module es global en bun: se exportan todas las funciones para no romper otros tests.
mock.module('../infrastructure/apple/ApnsService.js', () => ({
  sendPassUpdateNotification: mock(async () => {}),
  sendCampaignNotification: mock(async () => {}),
}))
mock.module('../infrastructure/google/GoogleWalletService.js', () => ({
  updateGoogleWalletObject: mock(async () => {}),
  updateGoogleWalletClass: mock(async () => {}),
  generateGoogleWalletUrl: mock(async () => 'https://pay.google.com/test'),
}))
const { UpdatePassDataUseCase } = await import('../application/pass/useCases/UpdatePassDataUseCase.js')

const now = new Date('2026-12-06T12:00:00Z')
const past = '2026-09-16T00:00:00Z'
const future = '2027-01-01T00:00:00Z'
const stampsRules = { type: 'stamps', totalStamps: 8, expiresInDays: 90 } as unknown as WalletRules

describe('extendExpiredPass', () => {
  it('extends an expired stamps pass by expiresInDays from now', () => {
    const data = { type: 'stamps', currentStamps: 1, expiresAt: past } as PassData
    expect(extendExpiredPass(data, stampsRules, now)).toEqual({
      previousExpiresAt: past,
      expiresAt: '2027-03-06T12:00:00.000Z',
    })
  })

  it('does nothing for valid passes, passes without expiry or wallets without days', () => {
    expect(extendExpiredPass({ type: 'stamps', currentStamps: 1, expiresAt: future } as PassData, stampsRules, now)).toBeNull()
    expect(extendExpiredPass({ type: 'stamps', currentStamps: 1, expiresAt: null } as PassData, stampsRules, now)).toBeNull()
    const noDays = { ...stampsRules, expiresInDays: null } as unknown as WalletRules
    expect(extendExpiredPass({ type: 'stamps', currentStamps: 1, expiresAt: past } as PassData, noDays, now)).toBeNull()
  })

  it('keeps the agreed validity of memberships, bundles, gift cards and coupons', () => {
    const rules = { expiresInDays: 30 } as unknown as WalletRules
    for (const type of ['membership', 'bundle', 'giftcard', 'coupon'] as const) {
      expect(extendExpiredPass({ type, expiresAt: past } as unknown as PassData, rules, now)).toBeNull()
    }
  })

  it('isPassExpired', () => {
    expect(isPassExpired({ type: 'points', currentPoints: 0, expiresAt: past } as PassData, now)).toBe(true)
    expect(isPassExpired({ type: 'points', currentPoints: 0, expiresAt: future } as PassData, now)).toBe(false)
    expect(isPassExpired({ type: 'daypass', used: false } as unknown as PassData, now)).toBe(false)
  })
})

describe('UpdatePassDataUseCase — scanning an expired pass', () => {
  function build(data: PassData) {
    const pass = { id: 'p1', token: 't1', walletId: 'w1', status: 'active', data }
    const wallet = { id: 'w1', organizationId: 'org-1', rules: stampsRules, settings: { ...DEFAULT_WALLET_SETTINGS } }
    const events: unknown[] = []
    const useCase = new UpdatePassDataUseCase(
      { findById: mock(async () => wallet) } as never,
      {
        findByToken: mock(async () => pass),
        update: mock(async (p: unknown) => p),
        findPushTokensByPassToken: mock(async () => []),
      } as never,
      { isMember: mock(async () => true) } as never,
      {} as never,
      { save: mock(async (e: unknown) => { events.push(e) }) } as never,
      { resolve: mock(async () => wallet) } as never,
      { resolve: mock(async () => null) } as never,
    )
    return { useCase, events }
  }
  const dto = { token: 't1', adminId: 'a1', organizationId: 'org-1', action: 'add_stamp' as const }

  it('adds the stamp, extends the validity and reports it', async () => {
    const { useCase, events } = build({ type: 'stamps', currentStamps: 1, expiresAt: past } as PassData)
    const result = await useCase.run(dto)

    expect((result.pass.data as { currentStamps: number }).currentStamps).toBe(2)
    expect(result.expiryExtended?.previousExpiresAt).toBe(past)
    expect(new Date((result.pass.data as { expiresAt: string }).expiresAt).getTime()).toBeGreaterThan(Date.now())
    expect(events[0]).toMatchObject({ type: 'stamp_added', metadata: { expiryExtended: { previousExpiresAt: past } } })
  })

  it('returns expiryExtended: null for a valid pass', async () => {
    const { useCase } = build({ type: 'stamps', currentStamps: 1, expiresAt: '2999-01-01T00:00:00Z' } as PassData)
    expect((await useCase.run(dto)).expiryExtended).toBeNull()
  })
})

describe('passSearchTerms', () => {
  it('normalizes accents/case and splits full names', () => {
    expect(passSearchTerms('  María   SERNA ')).toEqual(['maria', 'serna'])
    expect(passSearchTerms('')).toEqual([])
    expect(passSearchTerms(undefined)).toEqual([])
    expect(passSearchTerms('a b c d e f g')).toHaveLength(5)
  })

  it('escapes LIKE wildcards', () => {
    expect(escapeLike('100%_a\\b')).toBe('100\\%\\_a\\\\b')
  })
})
