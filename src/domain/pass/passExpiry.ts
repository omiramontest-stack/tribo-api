import type { PassData } from './entities/PassData.js'
import type { WalletRules } from '../wallet/entities/WalletRules.js'

const DAY_MS = 86_400_000

/**
 * Tipos de lealtad cuya vigencia se extiende al registrar una visita sobre un pase
 * caducado: la caducidad no debe impedir que un cliente que regresa siga acumulando.
 *
 * Se excluyen a propósito los tipos donde la vigencia ES el producto:
 *  - membership: la vigencia es lo que se paga (se renueva con `renew_membership`).
 *  - bundle / giftcard: paquete o saldo prepagado con fecha límite pactada.
 *  - coupon: un cupón vencido no se canjea.
 *  - daypass: no tiene vigencia por días.
 */
const EXTENDABLE_TYPES = new Set<PassData['type']>(['stamps', 'points', 'cashback'])

export function passExpiresAt(data: PassData): string | null {
  return 'expiresAt' in data ? (data.expiresAt ?? null) : null
}

export function isPassExpired(data: PassData, now: Date = new Date()): boolean {
  const expiresAt = passExpiresAt(data)
  return !!expiresAt && new Date(expiresAt) <= now
}

export interface ExpiryExtension {
  previousExpiresAt: string
  expiresAt: string
}

/**
 * Si el pase está caducado y su tipo lo permite, devuelve la nueva vigencia
 * (`now + expiresInDays`). Devuelve `null` cuando no aplica (vigente, sin vencimiento,
 * tipo no extensible o la wallet ya no define días de vigencia).
 */
export function extendExpiredPass(data: PassData, rules: WalletRules, now: Date = new Date()): ExpiryExtension | null {
  if (!EXTENDABLE_TYPES.has(data.type) || !isPassExpired(data, now)) return null
  const days = 'expiresInDays' in rules ? rules.expiresInDays : null
  if (!days) return null
  return {
    previousExpiresAt: passExpiresAt(data)!,
    expiresAt: new Date(now.getTime() + days * DAY_MS).toISOString(),
  }
}
