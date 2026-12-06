/**
 * Tests — configuración operativa por wallet: varios sellos por escaneo, monto de compra
 * (desactivado/opcional/obligatorio) y valores por defecto que no cambian nada.
 */
import { describe, it, expect, mock } from 'bun:test'
import { resolveWalletSettings, DEFAULT_WALLET_SETTINGS, MAX_STAMPS_PER_SCAN, type WalletSettings } from '../domain/wallet/entities/WalletSettings.js'
import { purchaseAmountForVisit, stampsForScan, VisitRuleError } from '../domain/pass/visitRules.js'
import { UpdateWalletSettingsUseCase } from '../application/wallet/useCases/UpdateWalletSettingsUseCase.js'
import { describeActivity } from '../domain/analytics/activityDescription.js'
import type { PassData } from '../domain/pass/entities/PassData.js'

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

describe('resolveWalletSettings', () => {
  it('defaults keep the classic behavior', () => {
    expect(resolveWalletSettings(null)).toEqual(DEFAULT_WALLET_SETTINGS)
    expect(DEFAULT_WALLET_SETTINGS).toMatchObject({ maxStampsPerScan: 1, purchaseAmount: 'off', averageTicket: null, rewardCost: null })
  })

  it('sanitizes invalid stored values', () => {
    expect(resolveWalletSettings({ maxStampsPerScan: 999, purchaseAmount: 'x', averageTicket: -5, rewardCost: 40, currency: 'usd' }))
      .toEqual({ maxStampsPerScan: MAX_STAMPS_PER_SCAN, purchaseAmount: 'off', averageTicket: null, rewardCost: 40, currency: 'MXN' })
  })
})

describe('visit rules', () => {
  it('limits stamps per scan', () => {
    expect(stampsForScan(undefined, { maxStampsPerScan: 1 })).toBe(1)
    expect(stampsForScan(3, { maxStampsPerScan: 5 })).toBe(3)
    expect(() => stampsForScan(2, { maxStampsPerScan: 1 })).toThrow(VisitRuleError)
  })

  it('stores the purchase amount only when enabled; required means required', () => {
    expect(purchaseAmountForVisit('add_stamp', 150, { purchaseAmount: 'off' })).toBeNull()
    expect(purchaseAmountForVisit('add_stamp', 150.456, { purchaseAmount: 'optional' })).toBe(150.46)
    expect(purchaseAmountForVisit('add_stamp', undefined, { purchaseAmount: 'optional' })).toBeNull()
    expect(() => purchaseAmountForVisit('use_bundle', undefined, { purchaseAmount: 'required' })).toThrow('monto')
    expect(purchaseAmountForVisit('add_cashback', 200, { purchaseAmount: 'required' })).toBeNull()
  })
})

describe('UpdatePassDataUseCase with wallet settings', () => {
  function build(settings: Partial<WalletSettings>, currentStamps = 1) {
    const pass = { id: 'p1', token: 't1', walletId: 'w1', status: 'active', data: { type: 'stamps', currentStamps, expiresAt: null } as PassData }
    const wallet = { id: 'w1', organizationId: 'org', rules: { type: 'stamps', totalStamps: 8, expiresInDays: null }, settings: { ...DEFAULT_WALLET_SETTINGS, ...settings } }
    const events: { metadata: Record<string, unknown> }[] = []
    const useCase = new UpdatePassDataUseCase(
      { findById: mock(async () => wallet) } as never,
      { findByToken: mock(async () => pass), update: mock(async (p: unknown) => p), findPushTokensByPassToken: mock(async () => []) } as never,
      { isMember: mock(async () => true) } as never,
      {} as never,
      { save: mock(async (e: { metadata: Record<string, unknown> }) => { events.push(e) }) } as never,
      { resolve: mock(async () => wallet) } as never,
      { resolve: mock(async () => null) } as never,
    )
    return { useCase, events }
  }
  const dto = { token: 't1', adminId: 'a', organizationId: 'org', action: 'add_stamp' as const }

  it('classic wallet: one stamp, no amount stored', async () => {
    const { useCase, events } = build({})
    const result = await useCase.run({ ...dto, purchaseAmount: 150 })
    expect((result.pass.data as { currentStamps: number }).currentStamps).toBe(2)
    expect(events[0].metadata).not.toHaveProperty('purchaseAmount')
    await expect(build({}).useCase.run({ ...dto, amount: 2 })).rejects.toMatchObject({ code: 'STAMPS_PER_SCAN_EXCEEDED' })
  })

  it('several stamps in one scan, capped at the card total', async () => {
    const { useCase, events } = build({ maxStampsPerScan: 5 }, 6)
    const result = await useCase.run({ ...dto, amount: 5 })
    expect((result.pass.data as { currentStamps: number }).currentStamps).toBe(8)
    expect(result.pass.status).toBe('completed')
    expect(events[0].metadata).toMatchObject({ quantity: 2, completed: true })
  })

  it('required purchase amount blocks the visit when missing and is stored when present', async () => {
    await expect(build({ purchaseAmount: 'required' }).useCase.run(dto)).rejects.toMatchObject({ code: 'PURCHASE_AMOUNT_REQUIRED' })
    const { useCase, events } = build({ purchaseAmount: 'required' })
    await useCase.run({ ...dto, purchaseAmount: 99.9 })
    expect(events[0].metadata.purchaseAmount).toBe(99.9)
  })
})

describe('UpdateWalletSettingsUseCase', () => {
  it('merges changes, only for owners/admins, without touching the pass design', async () => {
    const wallet = { id: 'w1', organizationId: 'org', settings: { ...DEFAULT_WALLET_SETTINGS } }
    const repo = { findById: mock(async () => wallet), updateSettings: mock(async (_id: string, s: WalletSettings) => ({ ...wallet, settings: s })), update: mock(async () => {}) }
    const orgs = { getMemberRole: mock(async () => 'admin') }
    const saved = await new UpdateWalletSettingsUseCase(repo as never, orgs as never)
      .run({ walletId: 'w1', organizationId: 'org', adminId: 'a', changes: { maxStampsPerScan: 3, averageTicket: 80 } })
    expect(saved.settings).toMatchObject({ maxStampsPerScan: 3, averageTicket: 80, purchaseAmount: 'off' })
    expect(repo.update).not.toHaveBeenCalled()

    const staff = { getMemberRole: mock(async () => 'staff') }
    await expect(new UpdateWalletSettingsUseCase(repo as never, staff as never)
      .run({ walletId: 'w1', organizationId: 'org', adminId: 'a', changes: {} })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
})

describe('activity description', () => {
  it('mentions several stamps and the purchase amount', () => {
    expect(describeActivity('stamp_added', { currentStamps: 5, totalStamps: 8, quantity: 3, purchaseAmount: 150 }))
      .toEqual({ title: '3 sellos agregados', detail: '5/8 sellos · compra de $150.00' })
  })
})
