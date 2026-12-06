import type { PassEventType } from './entities/PassEvent.js'

/** Eventos que cuentan como visita/escaneo del cliente en el negocio. */
export const SCAN_EVENT_TYPES: readonly PassEventType[] = [
  'stamp_added', 'stamp_redeemed', 'points_added', 'points_redeemed', 'cashback_added', 'cashback_redeemed',
  'membership_renewed', 'daypass_scanned', 'bundle_used', 'giftcard_credited', 'giftcard_redeemed', 'coupon_redeemed',
]

/** Eventos que cuentan como canje de un premio o beneficio. */
export const REDEEM_EVENT_TYPES: readonly PassEventType[] = [
  'stamp_redeemed', 'points_redeemed', 'cashback_redeemed', 'bundle_used', 'giftcard_redeemed', 'coupon_redeemed',
]
