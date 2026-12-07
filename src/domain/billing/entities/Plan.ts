export type PlanSlug = 'trial' | 'base' | 'pro'
export type AnalyticsLevel = 'none' | 'basic' | 'full'

export interface Plan {
  id: string
  slug: PlanSlug
  name: string
  price: number
  currency: string
  stripePriceId: string | null
  maxWallets: number
  maxPasses: number | null
  /** Negocios que se pueden tener con este plan (uno paga y los demás se incluyen). */
  maxOrganizations: number
  emailCampaigns: boolean
  smsCampaigns: boolean
  analyticsLevel: AnalyticsLevel
  geofencesPerWallet: number
  /** White-label: oculta el sello "Hecho con TriboWallet" en los pases. */
  removeBranding: boolean
  isActive: boolean
  createdAt: string
  updatedAt: string
}
