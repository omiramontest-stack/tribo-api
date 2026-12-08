/**
 * Tests — qué cuenta como visita, canje y venta, y la configuración de ganancias.
 *
 * - Reclamar el premio de sellos/puntos es canje, no una segunda visita.
 * - Cada tipo de wallet tiene al menos un evento de visita (campañas, inactividad, mapa de calor).
 * - Cada tipo de wallet con premio o consumo tiene su evento de canje (segmento "nunca canjeó").
 * - Una wallet eliminada aporta sus ingresos del periodo pero no cuenta en la configuración.
 */
import { describe, it, expect } from 'bun:test'
import { REDEEM_EVENT_TYPES, SCAN_EVENT_TYPES } from '../domain/analytics/eventGroups.js'
import { computeRevenue, type WalletRevenueRow } from '../domain/analytics/sections/Revenue.js'

const AVERAGE_TICKET = 100

describe('event groups', () => {
  it('does not count claiming a stamps/points reward as a visit', () => {
    expect(SCAN_EVENT_TYPES).not.toContain('stamp_redeemed')
    expect(SCAN_EVENT_TYPES).not.toContain('points_redeemed')
    expect(REDEEM_EVENT_TYPES).toEqual(expect.arrayContaining(['stamp_redeemed', 'points_redeemed']))
  })

  it('has a visit event for every wallet type', () => {
    const visitByType = {
      stamps: 'stamp_added', points: 'points_added', cashback: 'cashback_added', membership: 'membership_renewed',
      daypass: 'daypass_scanned', bundle: 'bundle_used', giftcard: 'giftcard_redeemed', coupon: 'coupon_redeemed',
    } as const
    for (const type of Object.values(visitByType)) expect(SCAN_EVENT_TYPES).toContain(type)
  })

  it('has a redeem event for every wallet type with a reward or balance', () => {
    for (const type of ['stamp_redeemed', 'points_redeemed', 'cashback_redeemed', 'bundle_used', 'giftcard_redeemed', 'coupon_redeemed'] as const) {
      expect(REDEEM_EVENT_TYPES).toContain(type)
    }
  })
})

function row(overrides: Partial<WalletRevenueRow>): WalletRevenueRow {
  return {
    walletId: 'w1', walletName: 'Café', walletType: 'stamps', settings: null, rules: null, walletDeleted: false,
    recordedSales: 0, recordedVisits: 0, unrecordedVisits: 0, rewards: 0,
    cashbackGiven: 0, cashbackRedeemed: 0, giftcardsSold: 0, giftcardsUsed: 0,
    ...overrides,
  }
}

describe('computeRevenue with deleted wallets', () => {
  it('keeps their income in the totals but leaves them out of the setup counts', () => {
    const live = row({ walletId: 'live', settings: { averageTicket: AVERAGE_TICKET } })
    const deleted = row({ walletId: 'gone', walletDeleted: true, giftcardsSold: 500 })
    const result = computeRevenue([live, deleted], [], 'MXN')

    expect(result.current.giftcardsSold).toBe(500)
    expect(result.byWallet.map(w => w.walletId)).toContain('gone')
    expect(result.setup.totalWallets).toBe(1)
    expect(result.setup.walletsWithEstimate).toBe(1)
    expect(result.byWallet.find(w => w.walletId === 'gone')?.deleted).toBe(true)
  })

  it('hides a deleted wallet that had no income or cost in the period', () => {
    const live = row({ walletId: 'live' })
    const deleted = row({ walletId: 'gone', walletDeleted: true, unrecordedVisits: 3 })
    expect(computeRevenue([live, deleted], [], 'MXN').byWallet.map(w => w.walletId)).toEqual(['live'])
  })
})
