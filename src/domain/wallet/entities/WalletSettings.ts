/**
 * Configuración operativa de una wallet. No cambia cómo se ve el pase: decide cómo se
 * registra cada visita y cómo se calculan las ganancias. Sin configurar, todo se comporta
 * como siempre (1 sello por escaneo, sin pedir monto, sin estimados).
 */
export const PURCHASE_AMOUNT_MODES = ['off', 'optional', 'required'] as const
export type PurchaseAmountMode = typeof PURCHASE_AMOUNT_MODES[number]

export interface WalletSettings {
  /** Sellos que el negocio puede dar en un solo escaneo (1 = comportamiento clásico). */
  maxStampsPerScan: number
  /** Si el escáner pide el monto de la compra al registrar una visita. */
  purchaseAmount: PurchaseAmountMode
  /** Gasto promedio por visita, para estimar ingresos cuando no se registra el monto. */
  averageTicket: number | null
  /** Lo que le cuesta al negocio cada premio entregado (para el retorno del programa). */
  rewardCost: number | null
  /** Moneda ISO 4217 de los montos. */
  currency: string
}

export const DEFAULT_CURRENCY = 'MXN'
export const MIN_STAMPS_PER_SCAN = 1
export const MAX_STAMPS_PER_SCAN = 20
export const MAX_MONEY_AMOUNT = 1_000_000
const CURRENCY_PATTERN = /^[A-Z]{3}$/

export const DEFAULT_WALLET_SETTINGS: WalletSettings = {
  maxStampsPerScan: MIN_STAMPS_PER_SCAN,
  purchaseAmount: 'off',
  averageTicket: null,
  rewardCost: null,
  currency: DEFAULT_CURRENCY,
}

function money(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= MAX_MONEY_AMOUNT ? value : null
}

/** Valores guardados (o ausentes) → configuración completa y válida. */
export function resolveWalletSettings(raw: unknown): WalletSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_WALLET_SETTINGS }
  const v = raw as Partial<Record<keyof WalletSettings, unknown>>
  const stamps = typeof v.maxStampsPerScan === 'number' && Number.isInteger(v.maxStampsPerScan)
    ? Math.min(MAX_STAMPS_PER_SCAN, Math.max(MIN_STAMPS_PER_SCAN, v.maxStampsPerScan))
    : MIN_STAMPS_PER_SCAN
  return {
    maxStampsPerScan: stamps,
    purchaseAmount: PURCHASE_AMOUNT_MODES.includes(v.purchaseAmount as PurchaseAmountMode) ? v.purchaseAmount as PurchaseAmountMode : 'off',
    averageTicket: money(v.averageTicket),
    rewardCost: money(v.rewardCost),
    currency: typeof v.currency === 'string' && CURRENCY_PATTERN.test(v.currency) ? v.currency : DEFAULT_CURRENCY,
  }
}
