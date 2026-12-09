import type { BillingRepository } from '../../../domain/billing/repository/BillingRepository.js'
import type { AnalyticsLevel, Plan, PlanSlug } from '../../../domain/billing/entities/Plan.js'
import type { SmsCreditPack } from '../../../domain/billing/entities/SmsCreditPack.js'

/** Lo que cualquiera puede ver de un plan: sin ids internos ni precios de Stripe. */
export interface PublicPlan {
  slug: PlanSlug
  name: string
  price: number
  currency: string
  maxWallets: number
  /** null = pases ilimitados. */
  maxPasses: number | null
  maxOrganizations: number
  emailCampaigns: boolean
  smsCampaigns: boolean
  analyticsLevel: AnalyticsLevel
  geofencesPerWallet: number
  removeBranding: boolean
}

export interface PublicSmsPack {
  name: string
  price: number
  currency: string
  credits: number
}

export interface PublicPricing {
  plans: PublicPlan[]
  smsPacks: PublicSmsPack[]
}

export function toPublicPlan(plan: Plan): PublicPlan {
  return {
    slug: plan.slug,
    name: plan.name,
    price: plan.price,
    currency: plan.currency,
    maxWallets: plan.maxWallets,
    maxPasses: plan.maxPasses,
    maxOrganizations: plan.maxOrganizations,
    emailCampaigns: plan.emailCampaigns,
    smsCampaigns: plan.smsCampaigns,
    analyticsLevel: plan.analyticsLevel,
    geofencesPerWallet: plan.geofencesPerWallet,
    removeBranding: plan.removeBranding,
  }
}

export function toPublicSmsPack(pack: SmsCreditPack): PublicSmsPack {
  return { name: pack.name, price: pack.price, currency: pack.currency, credits: pack.credits }
}

/**
 * Precios vigentes (planes y paquetes de SMS activos, de menor a mayor precio) para
 * la landing y cualquier página pública: la base de datos es la única fuente.
 */
export class GetPublicPricingUseCase {
  constructor(private readonly billingRepo: BillingRepository) {}

  async run(): Promise<PublicPricing> {
    const [plans, packs] = await Promise.all([
      this.billingRepo.findAllActivePlans(),
      this.billingRepo.findAllActivePacks(),
    ])
    return { plans: plans.map(toPublicPlan), smsPacks: packs.map(toPublicSmsPack) }
  }
}
