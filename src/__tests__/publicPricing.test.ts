/**
 * Tests — precios públicos para la landing.
 *
 * - Devuelve planes y paquetes de SMS activos tal como vienen de la base.
 * - No expone ids, precios de Stripe ni fechas internas.
 */
import { describe, it, expect, mock } from 'bun:test'
import { GetPublicPricingUseCase } from '../application/billing/useCases/GetPublicPricingUseCase.js'

const PRO_PLAN = {
  id: 'plan_pro', slug: 'pro', name: 'Pro', price: 149, currency: 'MXN', stripePriceId: 'price_secret',
  maxWallets: 30, maxPasses: 5000, maxOrganizations: 3, emailCampaigns: true, smsCampaigns: true,
  analyticsLevel: 'full', geofencesPerWallet: 10, removeBranding: true, isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
}
const SMS_PACK = {
  id: 'pack_1', name: 'Popular', price: 349, currency: 'MXN', credits: 400, stripePriceId: 'price_sms',
  isActive: true, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
}

function useCase() {
  const repo = {
    findAllActivePlans: mock(async () => [PRO_PLAN]),
    findAllActivePacks: mock(async () => [SMS_PACK]),
  }
  return new GetPublicPricingUseCase(repo as never)
}

describe('GetPublicPricingUseCase', () => {
  it('returns the active plans and SMS packs from the database', async () => {
    const pricing = await useCase().run()
    expect(pricing.plans).toEqual([{
      slug: 'pro', name: 'Pro', price: 149, currency: 'MXN', maxWallets: 30, maxPasses: 5000,
      maxOrganizations: 3, emailCampaigns: true, smsCampaigns: true, analyticsLevel: 'full',
      geofencesPerWallet: 10, removeBranding: true,
    }])
    expect(pricing.smsPacks).toEqual([{ name: 'Popular', price: 349, currency: 'MXN', credits: 400 }])
  })

  it('never exposes internal ids or Stripe prices', async () => {
    const body = JSON.stringify(await useCase().run())
    for (const secret of ['plan_pro', 'price_secret', 'pack_1', 'price_sms', 'isActive', 'createdAt']) {
      expect(body).not.toContain(secret)
    }
  })
})
