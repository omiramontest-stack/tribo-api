import type { WalletSettings } from '../wallet/entities/WalletSettings.js'

/**
 * Reglas de registro de una visita según la configuración de la wallet:
 * cuántos sellos se permiten por escaneo y cuándo se guarda/exige el monto de compra.
 */
export type VisitAction = 'add_stamp' | 'add_points' | 'use_bundle' | 'renew_membership'
export const VISIT_ACTIONS: readonly string[] = ['add_stamp', 'add_points', 'use_bundle', 'renew_membership']

const CENTS = 100

export class VisitRuleError extends Error {
  constructor(readonly code: 'STAMPS_PER_SCAN_EXCEEDED' | 'PURCHASE_AMOUNT_REQUIRED', message: string) {
    super(message)
    this.name = 'VisitRuleError'
  }
}

/** Sellos a dar en este escaneo (1 si no se indica). */
export function stampsForScan(requested: number | undefined, settings: Pick<WalletSettings, 'maxStampsPerScan'>): number {
  const quantity = requested ?? 1
  if (quantity > settings.maxStampsPerScan) {
    throw new VisitRuleError(
      'STAMPS_PER_SCAN_EXCEEDED',
      `Esta wallet permite hasta ${settings.maxStampsPerScan} ${settings.maxStampsPerScan === 1 ? 'sello' : 'sellos'} por escaneo`,
    )
  }
  return quantity
}

/**
 * Monto de compra a guardar con la visita, o `null`. Con el modo "off" se ignora (el
 * registro funciona como siempre); con "required" es obligatorio.
 */
export function purchaseAmountForVisit(
  action: string,
  amount: number | undefined,
  settings: Pick<WalletSettings, 'purchaseAmount'>,
): number | null {
  if (!VISIT_ACTIONS.includes(action) || settings.purchaseAmount === 'off') return null
  if (amount === undefined) {
    if (settings.purchaseAmount === 'required') {
      throw new VisitRuleError('PURCHASE_AMOUNT_REQUIRED', 'Ingresa el monto de la compra')
    }
    return null
  }
  return Math.round(amount * CENTS) / CENTS
}
