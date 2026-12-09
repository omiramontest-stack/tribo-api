/**
 * Tests — cupo de wallets compartido entre los negocios del plan.
 *
 * - Se suman las wallets de todos los negocios del plan.
 * - Con cupo lleno (p. ej. 10 entre 3 negocios) no se crea otra, desde ningún negocio.
 * - Tras bajar de plan las wallets de más se marcan (overLimit) y no se crean nuevas.
 * - El mensaje explica que el cupo es entre todos los negocios cuando aplica.
 * - GetPlanUsageUseCase usa el plan del negocio que paga.
 */
import { describe, it, expect, mock } from 'bun:test'
import { assertCanCreateWallet, summarizeWalletUsage } from '../domain/billing/planUsage.js'
import { GetPlanUsageUseCase } from '../application/billing/useCases/GetPlanUsageUseCase.js'

const POOL = 10
const THREE_BUSINESSES = [
  { organizationId: 'a', name: 'Café', wallets: 4 },
  { organizationId: 'b', name: 'Panadería', wallets: 3 },
  { organizationId: 'c', name: 'Heladería', wallets: 3 },
]

describe('summarizeWalletUsage', () => {
  it('adds up the wallets of every business in the plan', () => {
    expect(summarizeWalletUsage(POOL, THREE_BUSINESSES)).toMatchObject({ used: 10, max: 10, available: 0, overLimit: false })
  })

  it('flags wallets over the quota after a downgrade', () => {
    expect(summarizeWalletUsage(6, THREE_BUSINESSES)).toMatchObject({ used: 10, available: 0, overLimit: true })
  })

  it('has no quota without an active plan', () => {
    expect(summarizeWalletUsage(null, THREE_BUSINESSES).max).toBe(0)
  })
})

describe('assertCanCreateWallet', () => {
  it('allows creating while there is room in the shared quota', () => {
    const usage = summarizeWalletUsage(POOL, THREE_BUSINESSES.slice(0, 2))
    expect(() => assertCanCreateWallet(usage, true)).not.toThrow()
  })

  it('blocks creating once all businesses together reach the quota', () => {
    const usage = summarizeWalletUsage(POOL, THREE_BUSINESSES)
    expect(() => assertCanCreateWallet(usage, true)).toThrow('entre todos tus negocios (usas 10)')
  })

  it('keeps the message simple for single-business plans', () => {
    const usage = summarizeWalletUsage(3, [{ organizationId: 'a', name: 'Café', wallets: 3 }])
    expect(() => assertCanCreateWallet(usage, false)).toThrow('Tu plan incluye 3 wallets. Sube de plan')
  })
})

describe('GetPlanUsageUseCase', () => {
  it('uses the payer plan and every business in it', async () => {
    const now = new Date()
    const proPlan = { id: 'pro', slug: 'pro', maxWallets: POOL, maxOrganizations: 3, isActive: true }
    const useCase = new GetPlanUsageUseCase(
      {
        findSubscriptionByOrg: mock(async () => ({ planId: 'pro', status: 'active', currentPeriodEnd: new Date(now.getTime() + 1e9).toISOString() })),
        findAllActivePlans: mock(async () => [proPlan]),
      } as never,
      {
        findPayerOrganizationId: mock(async () => 'a'),
        countWalletsByOrganization: mock(async () => THREE_BUSINESSES),
      } as never,
    )
    const usage = await useCase.run('b')
    expect(usage.sharedAcrossBusinesses).toBe(true)
    expect(usage.wallets).toMatchObject({ used: 10, max: POOL, available: 0 })
  })
})
