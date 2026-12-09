/**
 * Tests — términos y condiciones de las wallets.
 *
 * - Toda wallet tiene términos: si el negocio no escribió los suyos, los estándar de su tipo.
 * - Los estándar usan las reglas vigentes de la wallet (premio, vigencia, descuento).
 * - Los del negocio reemplazan a los estándar; en blanco cuentan como no escritos.
 */
import { describe, it, expect } from 'bun:test'
import { standardWalletTerms, walletTerms } from '../domain/wallet/walletTerms.js'
import type { WalletRules } from '../domain/wallet/entities/WalletRules.js'

const BUSINESS = 'Dúo Café'

const RULES_BY_TYPE: WalletRules[] = [
  { type: 'stamps', totalStamps: 8, reward: 'Un café gratis', expiresInDays: null },
  { type: 'points', pointsLabel: 'puntos', reward: 'Postre', rewardThreshold: 100, expiresInDays: 30 },
  { type: 'cashback', cashbackPercent: 5, currency: 'MXN', expiresInDays: null },
  { type: 'membership', level: 'Oro', expiresInDays: 365 },
  { type: 'daypass', eventName: 'Cata', eventDate: '2026-12-20', venue: 'Centro', imageUrl: null },
  { type: 'bundle', totalUses: 10, label: 'clases', expiresInDays: 60 },
  { type: 'giftcard', initialBalance: null, currency: 'MXN', expiresInDays: 90 },
  { type: 'coupon', discount: 50, discountType: 'fixed', currency: 'MXN', expiresInDays: 15 },
]

describe('standardWalletTerms', () => {
  it.each(RULES_BY_TYPE.map(r => [r.type, r] as const))('builds terms for %s wallets', (_type, rules) => {
    const terms = standardWalletTerms({ businessName: BUSINESS, rules })
    expect(terms).toContain('personal e intransferible')
    expect(terms).toContain(BUSINESS)
    expect(terms).not.toContain('undefined')
  })

  it('uses the wallet rules', () => {
    expect(standardWalletTerms({ businessName: BUSINESS, rules: RULES_BY_TYPE[0] })).toContain('Al reunir 8 sellos obtienes: Un café gratis')
    expect(standardWalletTerms({ businessName: BUSINESS, rules: RULES_BY_TYPE[6] })).toContain('vence 90 días')
    expect(standardWalletTerms({ businessName: BUSINESS, rules: RULES_BY_TYPE[7] })).toContain('Descuento de $50.00')
  })
})

describe('walletTerms', () => {
  const rules = RULES_BY_TYPE[0]

  it('prefers the business terms', () => {
    expect(walletTerms({ businessName: BUSINESS, rules, businessRules: 'Solo sucursal centro' })).toBe('Solo sucursal centro')
  })

  it('falls back to the standard terms when empty or blank', () => {
    const standard = standardWalletTerms({ businessName: BUSINESS, rules })
    expect(walletTerms({ businessName: BUSINESS, rules, businessRules: null })).toBe(standard)
    expect(walletTerms({ businessName: BUSINESS, rules, businessRules: '   ' })).toBe(standard)
  })
})
