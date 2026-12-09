import type { Wallet } from './entities/Wallet.js'
import type { WalletRules } from './entities/WalletRules.js'
import { formatMoney } from './formatMoney.js'

/**
 * Términos y condiciones de una wallet. Todas las wallets los muestran: si el negocio
 * no escribió los suyos (`businessRules`), se usan los estándar de su tipo, armados con
 * sus propias reglas (premio, vigencia, descuento…) para que siempre estén al día.
 */
export type WalletTermsSource = Pick<Wallet, 'businessName' | 'rules' | 'businessRules'>

const PERCENT_SUFFIX = '%'

function validity(days: number | null, subject: string): string {
  return days
    ? `${subject} vence ${days} ${days === 1 ? 'día' : 'días'} después de emitirse; al vencer pierde sus beneficios.`
    : `${subject} no tiene fecha de vencimiento.`
}

/** Condiciones propias de cada tipo de wallet. */
function typeTerms(rules: WalletRules): string[] {
  switch (rules.type) {
    case 'stamps':
      return [
        'Se otorga un sello por visita con compra, registrado por el personal del negocio.',
        `Al reunir ${rules.totalStamps} sellos obtienes: ${rules.reward}. El premio se entrega al reclamarlo y la tarjeta vuelve a empezar.`,
        validity(rules.expiresInDays, 'La tarjeta'),
      ]
    case 'points':
      return [
        `Acumulas ${rules.pointsLabel} con tus compras, registrados por el personal del negocio.`,
        `Al llegar a ${rules.rewardThreshold} ${rules.pointsLabel} obtienes: ${rules.reward}.`,
        validity(rules.expiresInDays, 'La tarjeta'),
      ]
    case 'cashback':
      return [
        `Recibes ${rules.cashbackPercent}${PERCENT_SUFFIX} de cada compra registrada como saldo para usar en el negocio.`,
        'El saldo solo puede usarse en compras en el negocio y no es canjeable por efectivo.',
        validity(rules.expiresInDays, 'La tarjeta'),
      ]
    case 'membership':
      return [
        `Membresía nivel ${rules.level}: los beneficios aplican mientras esté vigente.`,
        validity(rules.expiresInDays, 'La membresía'),
      ]
    case 'daypass':
      return [
        `Válido para una sola entrada a ${rules.eventName} el ${rules.eventDate} en ${rules.venue}.`,
        'Se valida al ingresar; una vez usado no puede volver a utilizarse.',
      ]
    case 'bundle':
      return [
        `Incluye ${rules.totalUses} ${rules.label}; cada uso se descuenta al registrarlo el personal del negocio.`,
        'Los usos no son reembolsables ni canjeables por efectivo.',
        validity(rules.expiresInDays, 'El paquete'),
      ]
    case 'giftcard':
      return [
        `El saldo en ${rules.currency} puede usarse en una o varias compras en el negocio y puede recargarse.`,
        'No es reembolsable ni canjeable por efectivo. Si la compra supera el saldo, la diferencia se paga por otro medio.',
        validity(rules.expiresInDays, 'La tarjeta'),
      ]
    case 'coupon': {
      const discount = rules.discountType === 'percent'
        ? `${rules.discount}${PERCENT_SUFFIX}`
        : formatMoney(rules.discount, rules.currency ?? 'MXN')
      return [
        `Descuento de ${discount} en una sola compra; se valida al usarlo y no puede volver a utilizarse.`,
        'No acumulable con otras promociones salvo que el negocio lo indique. No canjeable por efectivo.',
        validity(rules.expiresInDays, 'El cupón'),
      ]
    }
  }
}

/** Términos estándar de la wallet (los que se muestran si el negocio no escribió los suyos). */
export function standardWalletTerms(wallet: Pick<Wallet, 'businessName' | 'rules'>): string {
  return [
    ...typeTerms(wallet.rules),
    'Este pase es personal e intransferible.',
    `${wallet.businessName} puede modificar o terminar el programa; los cambios se avisan en este pase.`,
  ].map(line => `• ${line}`).join('\n')
}

/** Términos que ve el cliente: los del negocio si los escribió; si no, los estándar. */
export function walletTerms(wallet: WalletTermsSource): string {
  return wallet.businessRules?.trim() || standardWalletTerms(wallet)
}
