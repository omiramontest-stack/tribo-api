const LOCALE = 'es-MX'
const CENTS_DIGITS = 2

/**
 * Monto para mostrar en los pases: "$1,250.00" en MXN, "USD 1,250.00" en otras monedas
 * (formato es-MX). Si la moneda no es un código ISO válido, cae a "XYZ 1250.00".
 */
export function formatMoney(amount: number, currency: string): string {
  try {
    return amount.toLocaleString(LOCALE, {
      style: 'currency',
      currency,
      minimumFractionDigits: CENTS_DIGITS,
      maximumFractionDigits: CENTS_DIGITS,
    })
  } catch {
    return `${currency} ${amount.toFixed(CENTS_DIGITS)}`
  }
}
