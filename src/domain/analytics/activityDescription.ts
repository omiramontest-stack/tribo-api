import type { PassEventType } from './entities/PassEvent.js'
import { BUSINESS_LOCALE, BUSINESS_TIME_ZONE } from './businessTimeZone.js'

/**
 * Texto legible de un evento de actividad: fuente única para el panel y la exportación
 * CSV. La metadata se lee de forma defensiva: eventos antiguos pueden no traer campos.
 */
export interface ActivityDescription {
  title: string
  detail: string | null
}

type Metadata = Record<string, unknown> | null

const MONEY_DECIMALS = 2

function num(meta: Metadata, key: string): number | null {
  const value = meta?.[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function str(meta: Metadata, key: string): string | null {
  const value = meta?.[key]
  return typeof value === 'string' && value.trim() ? value : null
}

function money(amount: number | null): string | null {
  return amount === null ? null : `$${amount.toFixed(MONEY_DECIMALS)}`
}

/** "+$45.00" / "-$10.00", o null si no hay monto. */
function signedMoney(sign: '+' | '-', amount: number | null): string | null {
  const formatted = money(amount)
  return formatted ? `${sign}${formatted}` : null
}

/** "saldo $120.00", "hasta 6 mar 2027"… o null si no hay valor. */
function prefixed(prefix: string, value: string | null): string | null {
  return value ? `${prefix} ${value}` : null
}

function joinParts(...parts: (string | null)[]): string | null {
  const present = parts.filter((p): p is string => !!p)
  return present.length ? present.join(' · ') : null
}

function shortDate(iso: string | null): string | null {
  if (!iso) return null
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleDateString(BUSINESS_LOCALE, { day: 'numeric', month: 'short', year: 'numeric', timeZone: BUSINESS_TIME_ZONE })
}

/** Monto de compra registrado con la visita (configuración "monto de compra" de la wallet). */
function purchaseNote(meta: Metadata): string | null {
  return prefixed('compra de', money(num(meta, 'purchaseAmount')))
}

/** Aviso que se agrega cuando una visita reactivó un pase caducado (fase de caducidad). */
function expiryRenewalNote(meta: Metadata): string | null {
  const extended = meta?.expiryExtended as { expiresAt?: unknown } | undefined
  const until = typeof extended?.expiresAt === 'string' ? shortDate(extended.expiresAt) : null
  return until ? `vigencia renovada hasta ${until}` : null
}

const LINK_CHANNEL_LABEL: Record<string, string> = {
  whatsapp: 'por WhatsApp',
  qr: 'con QR',
  sms: 'por SMS',
}

type Describer = (meta: Metadata) => ActivityDescription

const DESCRIBERS: Record<PassEventType, Describer> = {
  pass_created: () => ({ title: 'Pase creado', detail: null }),
  pass_deleted: () => ({ title: 'Pase eliminado', detail: null }),
  link_sent: (m) => ({ title: 'Enlace de descarga enviado', detail: LINK_CHANNEL_LABEL[str(m, 'channel') ?? 'sms'] ?? null }),
  stamp_added: (m) => {
    const current = num(m, 'currentStamps')
    const total = num(m, 'totalStamps')
    const quantity = num(m, 'quantity') ?? 1
    const several = quantity > 1
    return {
      title: m?.completed === true ? 'Tarjeta de sellos completa' : several ? `${quantity} sellos agregados` : 'Sello agregado',
      detail: joinParts(
        current !== null && total !== null ? `${current}/${total} sellos` : null,
        purchaseNote(m),
        expiryRenewalNote(m),
      ),
    }
  },
  stamp_redeemed: (m) => {
    const cycles = num(m, 'completedCycles')
    return { title: 'Premio de sellos entregado', detail: cycles !== null ? `Ciclo ${cycles}` : null }
  },
  points_added: (m) => {
    const amount = num(m, 'amount')
    const current = num(m, 'currentPoints')
    const goal = num(m, 'rewardThreshold')
    return {
      title: 'Puntos agregados',
      detail: joinParts(
        amount !== null ? `+${amount}` : null,
        current !== null && goal !== null ? `${current}/${goal}` : null,
        purchaseNote(m),
        expiryRenewalNote(m),
      ),
    }
  },
  points_redeemed: () => ({ title: 'Premio de puntos entregado', detail: null }),
  cashback_added: (m) => ({
    title: 'Cashback acumulado',
    detail: joinParts(
      signedMoney('+', num(m, 'cashbackAmount')),
      prefixed('compra de', money(num(m, 'purchaseAmount'))),
      expiryRenewalNote(m),
    ),
  }),
  cashback_redeemed: (m) => ({
    title: 'Cashback canjeado',
    detail: joinParts(signedMoney('-', num(m, 'amount')), prefixed('saldo', money(num(m, 'balance')))),
  }),
  membership_renewed: (m) => ({ title: 'Membresía renovada', detail: joinParts(prefixed('hasta', shortDate(str(m, 'expiresAt'))), purchaseNote(m)) }),
  daypass_scanned: (m) => ({ title: 'Day Pass validado', detail: str(m, 'eventName') }),
  bundle_used: (m) => {
    const remaining = num(m, 'remainingUses')
    return { title: 'Uso de paquete registrado', detail: joinParts(remaining !== null ? `quedan ${remaining}` : null, purchaseNote(m)) }
  },
  giftcard_issued: (m) => ({
    title: 'Gift card emitida',
    detail: joinParts(prefixed('carga inicial', money(num(m, 'amount')))),
  }),
  giftcard_credited: (m) => ({
    title: 'Saldo agregado a gift card',
    detail: joinParts(signedMoney('+', num(m, 'amount')), prefixed('saldo', money(num(m, 'currentBalance')))),
  }),
  giftcard_redeemed: (m) => ({
    title: 'Gift card usada',
    detail: joinParts(signedMoney('-', num(m, 'amount')), prefixed('saldo', money(num(m, 'currentBalance')))),
  }),
  coupon_redeemed: (m) => ({ title: 'Cupón canjeado', detail: str(m, 'discountLabel') }),
  wallet_upgraded: (m) => {
    const from = num(m, 'from')
    const to = num(m, 'to')
    return { title: 'Subió de nivel', detail: from !== null && to !== null ? `Nivel ${from} → ${to}` : null }
  },
}

export function describeActivity(type: PassEventType, metadata: Metadata): ActivityDescription {
  return DESCRIBERS[type](metadata)
}
