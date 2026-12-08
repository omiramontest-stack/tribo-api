import { resolveWalletSettings } from '../../wallet/entities/WalletSettings.js'

/**
 * Ganancias del programa en un periodo.
 *
 * - Reales: montos de compra registrados al escanear, cashback y gift cards.
 * - Estimadas: visitas SIN monto registrado × ticket promedio de su wallet (nunca se
 *   suman dos veces: si una visita trae monto, ya cuenta como real).
 * - Costo del programa: premios entregados × costo del premio + cashback canjeado.
 * Sin configuración, la wallet no aporta estimados ni costos (no se inventan números).
 */

/** Totales crudos de una wallet en el periodo (los calcula SQL). */
export interface WalletRevenueRow {
  walletId: string
  walletName: string
  walletType: string
  settings: unknown
  rules: unknown
  /** Wallet eliminada que aún aporta ingresos al periodo (no cuenta en la configuración). */
  walletDeleted: boolean
  recordedSales: number
  recordedVisits: number
  unrecordedVisits: number
  rewards: number
  cashbackGiven: number
  cashbackRedeemed: number
  giftcardsSold: number
  giftcardsUsed: number
}

export interface RevenueTotals {
  /** Montos de compra registrados (escaneos con monto + compras de cashback). */
  recordedSales: number
  recordedVisits: number
  /** recordedSales / recordedVisits; `null` sin compras registradas. */
  averageTicket: number | null
  giftcardsSold: number
  giftcardsUsed: number
  cashbackGiven: number
  cashbackRedeemed: number
  /** `null` si ninguna wallet tiene ticket promedio configurado. */
  estimatedSales: number | null
  unrecordedVisits: number
  rewards: number
  /** `null` si ninguna wallet tiene costo de premio configurado. */
  rewardsCost: number | null
  /** recordedSales + giftcardsSold + estimatedSales. */
  totalRevenue: number
  /** rewardsCost + cashbackRedeemed. */
  programCost: number
  /** (totalRevenue − programCost) / programCost × 100; `null` sin costo. */
  roiPercent: number | null
}

export interface WalletRevenue extends RevenueTotals {
  walletId: string
  walletName: string
  currency: string
  hasEstimate: boolean
  /** Wallet eliminada: solo aparece en los periodos en que generó ingresos o costos. */
  deleted: boolean
}

export interface RevenueSection {
  currency: string
  /** Hay wallets con distintas monedas: los totales las suman sin convertir. */
  mixedCurrencies: boolean
  current: RevenueTotals
  previous: RevenueTotals
  byWallet: WalletRevenue[]
  setup: { totalWallets: number; walletsWithEstimate: number; walletsWithRewardCost: number; walletsAskingAmount: number }
}

const CENTS = 100
const PERCENT = 100
const round = (value: number) => Math.round(value * CENTS) / CENTS

function walletCurrency(row: WalletRevenueRow, fallback: string): string {
  const rulesCurrency = (row.rules as { currency?: unknown } | null)?.currency
  return typeof rulesCurrency === 'string' && rulesCurrency ? rulesCurrency.toUpperCase() : fallback
}

function walletTotals(row: WalletRevenueRow): WalletRevenue {
  const settings = resolveWalletSettings(row.settings)
  const estimatedSales = settings.averageTicket !== null ? row.unrecordedVisits * settings.averageTicket : null
  const rewardsCost = settings.rewardCost !== null ? row.rewards * settings.rewardCost : null
  return {
    ...finalize({
      recordedSales: row.recordedSales,
      recordedVisits: row.recordedVisits,
      giftcardsSold: row.giftcardsSold,
      giftcardsUsed: row.giftcardsUsed,
      cashbackGiven: row.cashbackGiven,
      cashbackRedeemed: row.cashbackRedeemed,
      estimatedSales,
      unrecordedVisits: row.unrecordedVisits,
      rewards: row.rewards,
      rewardsCost,
    }),
    walletId: row.walletId,
    walletName: row.walletName,
    currency: walletCurrency(row, settings.currency),
    hasEstimate: settings.averageTicket !== null,
    deleted: row.walletDeleted,
  }
}

type BaseTotals = Omit<RevenueTotals, 'averageTicket' | 'totalRevenue' | 'programCost' | 'roiPercent'>

function finalize(base: BaseTotals): RevenueTotals {
  const totalRevenue = base.recordedSales + base.giftcardsSold + (base.estimatedSales ?? 0)
  const programCost = (base.rewardsCost ?? 0) + base.cashbackRedeemed
  return {
    ...base,
    recordedSales: round(base.recordedSales),
    estimatedSales: base.estimatedSales === null ? null : round(base.estimatedSales),
    rewardsCost: base.rewardsCost === null ? null : round(base.rewardsCost),
    averageTicket: base.recordedVisits ? round(base.recordedSales / base.recordedVisits) : null,
    totalRevenue: round(totalRevenue),
    programCost: round(programCost),
    roiPercent: programCost > 0 ? Math.round(((totalRevenue - programCost) / programCost) * PERCENT) : null,
  }
}

function sumTotals(wallets: WalletRevenue[]): RevenueTotals {
  const sum = (pick: (w: WalletRevenue) => number) => wallets.reduce((acc, w) => acc + pick(w), 0)
  const sumNullable = (pick: (w: WalletRevenue) => number | null) =>
    wallets.some(w => pick(w) !== null) ? wallets.reduce((acc, w) => acc + (pick(w) ?? 0), 0) : null
  return finalize({
    recordedSales: sum(w => w.recordedSales),
    recordedVisits: sum(w => w.recordedVisits),
    giftcardsSold: sum(w => w.giftcardsSold),
    giftcardsUsed: sum(w => w.giftcardsUsed),
    cashbackGiven: sum(w => w.cashbackGiven),
    cashbackRedeemed: sum(w => w.cashbackRedeemed),
    estimatedSales: sumNullable(w => w.estimatedSales),
    unrecordedVisits: sum(w => w.unrecordedVisits),
    rewards: sum(w => w.rewards),
    rewardsCost: sumNullable(w => w.rewardsCost),
  })
}

/** Moneda más frecuente entre las wallets (la de los totales). */
function primaryCurrency(wallets: WalletRevenue[], fallback: string): string {
  const counts = new Map<string, number>()
  for (const w of wallets) counts.set(w.currency, (counts.get(w.currency) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback
}

/** Una wallet eliminada sin dinero en el periodo no aporta nada: no se muestra. */
function isVisible(wallet: WalletRevenue): boolean {
  return !wallet.deleted || wallet.totalRevenue > 0 || wallet.programCost > 0
}

export function computeRevenue(current: WalletRevenueRow[], previous: WalletRevenueRow[], fallbackCurrency: string): RevenueSection {
  const byWallet = current.map(walletTotals).filter(isVisible)
  const liveWallets = current.filter(r => !r.walletDeleted)
  const settingsList = liveWallets.map(r => resolveWalletSettings(r.settings))
  return {
    currency: primaryCurrency(byWallet, fallbackCurrency),
    mixedCurrencies: new Set(byWallet.map(w => w.currency)).size > 1,
    current: sumTotals(byWallet),
    previous: sumTotals(previous.map(walletTotals)),
    byWallet: byWallet.sort((a, b) => b.totalRevenue - a.totalRevenue),
    setup: {
      totalWallets: liveWallets.length,
      walletsWithEstimate: settingsList.filter(s => s.averageTicket !== null).length,
      walletsWithRewardCost: settingsList.filter(s => s.rewardCost !== null).length,
      walletsAskingAmount: settingsList.filter(s => s.purchaseAmount !== 'off').length,
    },
  }
}
