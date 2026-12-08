import type { PassEventType } from './entities/PassEvent.js'

/**
 * Eventos que cuentan como visita/escaneo del cliente en el negocio.
 *
 * `stamp_redeemed` y `points_redeemed` NO son visitas: se registran al reclamar el premio
 * (reinicio del ciclo), casi siempre en la misma visita del último sello, y contarlos
 * duplicaría esa visita. Siguen contando como canje en REDEEM_EVENT_TYPES.
 */
export const SCAN_EVENT_TYPES: readonly PassEventType[] = [
  'stamp_added', 'points_added', 'cashback_added', 'cashback_redeemed',
  'membership_renewed', 'daypass_scanned', 'bundle_used', 'giftcard_credited', 'giftcard_redeemed', 'coupon_redeemed',
]

/** Eventos que cuentan como canje de un premio o beneficio. */
export const REDEEM_EVENT_TYPES: readonly PassEventType[] = [
  'stamp_redeemed', 'points_redeemed', 'cashback_redeemed', 'bundle_used', 'giftcard_redeemed', 'coupon_redeemed',
]

/** Visitas en las que se puede registrar un monto de compra (ventas reales). */
export const PURCHASE_EVENT_TYPES: readonly PassEventType[] = [
  'stamp_added', 'points_added', 'bundle_used', 'membership_renewed', 'cashback_added',
]

/** Visitas sin monto que se pueden estimar con el ticket promedio. */
export const ESTIMABLE_VISIT_TYPES: readonly PassEventType[] = ['stamp_added', 'points_added', 'bundle_used']

/** Premios que le cuestan al negocio (se multiplican por el costo del premio). */
export const REWARD_EVENT_TYPES: readonly PassEventType[] = ['stamp_redeemed', 'points_redeemed', 'coupon_redeemed']

/** Ventas de saldo de gift card: la carga al emitir y cada recarga (no cuentan como visita). */
export const GIFTCARD_SALE_EVENT_TYPES: readonly PassEventType[] = ['giftcard_issued', 'giftcard_credited']
