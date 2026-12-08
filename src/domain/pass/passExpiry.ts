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

/** Tipos prepagados cuya vigencia se reinicia en cada recarga: recargar es una venta nueva. */
const RENEWS_ON_RELOAD = new Set<PassData['type']>(['giftcard'])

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

/**
 * Al recargar una gift card su vigencia vuelve a contar desde hoy (`now + expiresInDays`),
 * esté vigente o caducada. Nunca acorta una fecha más lejana.
 *
 * Devuelve `null` cuando no aplica: tipo no recargable, wallet sin días de vigencia o
 * tarjeta emitida sin vencimiento (no se le impone uno al recargarla).
 */
export function renewOnReload(data: PassData, rules: WalletRules, now: Date = new Date()): ExpiryExtension | null {
  if (!RENEWS_ON_RELOAD.has(data.type)) return null
  const previousExpiresAt = passExpiresAt(data)
  const days = 'expiresInDays' in rules ? rules.expiresInDays : null
  if (!previousExpiresAt || !days) return null

  const renewed = new Date(now.getTime() + days * DAY_MS)
  if (renewed <= new Date(previousExpiresAt)) return null
  return { previousExpiresAt, expiresAt: renewed.toISOString() }
}
