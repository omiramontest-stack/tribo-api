/**
 * Tests — gift cards con monto variable.
 *
 * - El monto elegido al emitir manda sobre el sugerido de la wallet (redondeado a centavos).
 * - Sin monto elegido se usa el sugerido; sin ninguno, INITIAL_BALANCE_REQUIRED y no se guarda nada.
 * - La carga inicial se registra como venta (`giftcard_issued`), además de `pass_created`.
 * - Los montos rápidos se guardan sin duplicados y ordenados.
 */
import { describe, it, expect, mock } from 'bun:test'
import { normalizePresetAmounts, resolveInitialBalance } from '../domain/pass/giftcardIssuance.js'
import { GeneratePassUseCase } from '../application/pass/useCases/GeneratePassUseCase.js'
import type { GiftCardRules } from '../domain/wallet/entities/WalletRules.js'
import type { Pass } from '../domain/pass/entities/Pass.js'
import type { PassEvent } from '../domain/analytics/entities/PassEvent.js'

const ORG_ID = 'org-1'
const WALLET_ID = 'wallet-1'
const ADMIN_ID = 'admin-1'
const SUGGESTED = 500
const CHOSEN = 250

const rules = (initialBalance: number | null): GiftCardRules =>
  ({ type: 'giftcard', initialBalance, currency: 'MXN', expiresInDays: null })

function setup(initialBalance: number | null) {
  const saved: Pass[] = []
  const events: PassEvent[] = []
  const useCase = new GeneratePassUseCase(
    { findById: mock(async () => ({ id: WALLET_ID, organizationId: ORG_ID, type: 'giftcard', rules: rules(initialBalance) })) } as never,
    { save: mock(async (pass: Pass) => { saved.push(pass); return pass }) } as never,
    { isMember: mock(async () => true) } as never,
    { save: mock(async (event: PassEvent) => { events.push(event) }) } as never,
  )
  const issue = (amount?: number) => useCase.run({
    walletId: WALLET_ID, adminId: ADMIN_ID, organizationId: ORG_ID,
    firstName: 'Ana', lastName: 'López', phone: '5550000000', initialBalance: amount,
  })
  return { saved, events, issue }
}

describe('resolveInitialBalance', () => {
  it('prefers the amount chosen at issuance, rounded to cents', () => {
    expect(resolveInitialBalance(CHOSEN + 0.004, { initialBalance: SUGGESTED })).toBe(CHOSEN)
  })

  it('falls back to the wallet suggestion', () => {
    expect(resolveInitialBalance(undefined, { initialBalance: SUGGESTED })).toBe(SUGGESTED)
  })

  it('requires an amount when the wallet has no suggestion', () => {
    expect(() => resolveInitialBalance(undefined, { initialBalance: null })).toThrow('Indica el monto')
  })
})

describe('normalizePresetAmounts', () => {
  it('dedupes and sorts ascending', () => {
    expect(normalizePresetAmounts([500, 100, 500, 250.004])).toEqual([100, 250, 500])
  })
})

describe('GeneratePassUseCase — gift card', () => {
  it('issues the card with the chosen amount and records it as a sale', async () => {
    const { saved, events, issue } = setup(SUGGESTED)
    await issue(CHOSEN)

    expect(saved[0].data).toMatchObject({ type: 'giftcard', initialBalance: CHOSEN, currentBalance: CHOSEN })
    expect(events.map(e => e.type)).toEqual(['pass_created', 'giftcard_issued'])
    expect(events[1].metadata).toEqual({ amount: CHOSEN, currentBalance: CHOSEN })
  })

  it('uses the suggested amount when none is chosen', async () => {
    const { saved, issue } = setup(SUGGESTED)
    await issue()
    expect(saved[0].data).toMatchObject({ initialBalance: SUGGESTED, currentBalance: SUGGESTED })
  })

  it('rejects issuance without any amount and saves nothing', async () => {
    const { saved, events, issue } = setup(null)
    await expect(issue()).rejects.toMatchObject({ code: 'INITIAL_BALANCE_REQUIRED', statusCode: 400 })
    expect(saved).toHaveLength(0)
    expect(events).toHaveLength(0)
  })
})
