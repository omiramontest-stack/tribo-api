import type { GiftCardRules } from '../wallet/entities/WalletRules.js'

/**
 * Emisión de gift cards con monto variable: la wallet puede sugerir una carga inicial
 * (`initialBalance`) y montos rápidos (`presetAmounts`), pero quien emite decide el
 * monto de cada tarjeta. Así un mismo diseño sirve para vender $100, $500 o cualquier monto.
 */

const CENTS = 100
export const MAX_GIFTCARD_PRESETS = 6

export class GiftCardIssuanceError extends Error {
  constructor(readonly code: 'INITIAL_BALANCE_REQUIRED', message: string) {
    super(message)
    this.name = 'GiftCardIssuanceError'
  }
}

/**
 * Carga inicial de una gift card nueva: el monto elegido al emitir manda; si no se
 * indica, se usa el sugerido de la wallet. Sin ninguno de los dos no se puede emitir.
 */
export function resolveInitialBalance(requested: number | undefined, rules: Pick<GiftCardRules, 'initialBalance'>): number {
  const amount = requested ?? rules.initialBalance
  if (amount === null || amount === undefined) {
    throw new GiftCardIssuanceError('INITIAL_BALANCE_REQUIRED', 'Indica el monto con el que se carga la gift card')
  }
  return Math.round(amount * CENTS) / CENTS
}

/** Montos rápidos sin duplicados y en orden ascendente. */
export function normalizePresetAmounts(amounts: readonly number[]): number[] {
  return [...new Set(amounts.map(a => Math.round(a * CENTS) / CENTS))].sort((a, b) => a - b)
}
