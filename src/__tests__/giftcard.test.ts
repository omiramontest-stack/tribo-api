/**
 * Tests — gift card recargable.
 *
 * - Recargar suma al saldo y canjear lo descuenta (redondeado a centavos).
 * - Canjear más que el saldo falla con INSUFFICIENT_BALANCE y no guarda nada.
 * - Con saldo en cero el pase sigue activo: se puede recargar y reutilizar.
 * - Cada recarga reinicia la vigencia (now + expiresInDays) sin acortarla nunca;
 *   canjear no la toca y una tarjeta emitida sin vencimiento no recibe uno.
 */
import { describe, it, expect, mock } from 'bun:test'
import { renewOnReload } from '../domain/pass/passExpiry.js'
import type { PassData } from '../domain/pass/entities/PassData.js'
import type { GiftCardRules, WalletRules } from '../domain/wallet/entities/WalletRules.js'
import { DEFAULT_WALLET_SETTINGS } from '../domain/wallet/entities/WalletSettings.js'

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

const DAY_MS = 86_400_000
const VALIDITY_DAYS = 90
const now = new Date('2026-12-06T12:00:00Z')
const past = '2026-09-16T00:00:00Z'
const farFuture = '2999-01-01T00:00:00.000Z'

const rulesWithExpiry: GiftCardRules = { type: 'giftcard', initialBalance: 500, currency: 'MXN', expiresInDays: VALIDITY_DAYS }
const rulesWithoutExpiry: GiftCardRules = { ...rulesWithExpiry, expiresInDays: null }

function giftcard(currentBalance: number, expiresAt: string | null = null): PassData {
  return { type: 'giftcard', initialBalance: 500, currentBalance, expiresAt }
}

describe('renewOnReload', () => {
  it('restarts the validity from now, even on an expired card', () => {
    expect(renewOnReload(giftcard(0, past), rulesWithExpiry, now)).toEqual({
      previousExpiresAt: past,
      expiresAt: new Date(now.getTime() + VALIDITY_DAYS * DAY_MS).toISOString(),
    })
  })

  it('never shortens a later expiry', () => {
    expect(renewOnReload(giftcard(0, farFuture), rulesWithExpiry, now)).toBeNull()
  })

  it('does not impose an expiry on a card issued without one', () => {
    expect(renewOnReload(giftcard(0, null), rulesWithExpiry, now)).toBeNull()
  })

  it('does nothing when the wallet has no validity days or for other types', () => {
    expect(renewOnReload(giftcard(0, past), rulesWithoutExpiry, now)).toBeNull()
    const cashback = { type: 'cashback', balance: 0, expiresAt: past } as PassData
    expect(renewOnReload(cashback, { ...rulesWithExpiry, type: 'cashback' } as unknown as WalletRules, now)).toBeNull()
  })
})

describe('UpdatePassDataUseCase — giftcard', () => {
  function build(data: PassData, rules: GiftCardRules = rulesWithExpiry) {
    const pass = { id: 'p1', token: 't1', walletId: 'w1', status: 'active', data }
    const wallet = { id: 'w1', organizationId: 'org-1', rules, settings: { ...DEFAULT_WALLET_SETTINGS } }
    const events: unknown[] = []
    const update = mock(async (p: unknown) => p)
    const useCase = new UpdatePassDataUseCase(
      { findById: mock(async () => wallet) } as never,
      {
        findByToken: mock(async () => pass),
        update,
        findPushTokensByPassToken: mock(async () => []),
      } as never,
      { isMember: mock(async () => true) } as never,
      {} as never,
      { save: mock(async (e: unknown) => { events.push(e) }) } as never,
      { resolve: mock(async () => wallet) } as never,
      { resolve: mock(async () => null) } as never,
    )
    return { useCase, events, update }
  }
  const base = { token: 't1', adminId: 'a1', organizationId: 'org-1' }
  const balanceOf = (data: PassData) => (data as { currentBalance: number }).currentBalance

  it('reloads the balance and keeps a zero-balance card active', async () => {
    const { useCase, events } = build(giftcard(0, null))
    const result = await useCase.run({ ...base, action: 'add_giftcard', amount: 150.255 })

    expect(balanceOf(result.pass.data)).toBe(150.26)
    expect(result.pass.status).toBe('active')
    expect(events[0]).toMatchObject({ type: 'giftcard_credited', metadata: { amount: 150.255, currentBalance: 150.26 } })
  })

  it('renews the validity on reload and reports it', async () => {
    const { useCase, events } = build(giftcard(20, past))
    const result = await useCase.run({ ...base, action: 'add_giftcard', amount: 100 })

    expect(result.expiryExtended?.previousExpiresAt).toBe(past)
    expect(new Date((result.pass.data as { expiresAt: string }).expiresAt).getTime()).toBeGreaterThan(Date.now())
    expect(events[0]).toMatchObject({ metadata: { expiryExtended: { previousExpiresAt: past } } })
  })

  it('redeems down to zero without completing the pass or touching the validity', async () => {
    const { useCase, events } = build(giftcard(80, past))
    const result = await useCase.run({ ...base, action: 'subtract_giftcard', amount: 80 })

    expect(balanceOf(result.pass.data)).toBe(0)
    expect(result.pass.status).toBe('active')
    expect(result.expiryExtended).toBeNull()
    expect((result.pass.data as { expiresAt: string }).expiresAt).toBe(past)
    expect(events[0]).toMatchObject({ type: 'giftcard_redeemed', metadata: { amount: 80, currentBalance: 0 } })
  })

  it('rejects a redemption above the balance without saving', async () => {
    const { useCase, update } = build(giftcard(50))
    await expect(useCase.run({ ...base, action: 'subtract_giftcard', amount: 50.01 }))
      .rejects.toMatchObject({ code: 'INSUFFICIENT_BALANCE' })
    expect(update).not.toHaveBeenCalled()
  })

  it('rejects a missing or non-positive amount', async () => {
    const { useCase } = build(giftcard(50))
    for (const amount of [undefined, 0, -10]) {
      await expect(useCase.run({ ...base, action: 'add_giftcard', amount }))
        .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    }
  })
})
