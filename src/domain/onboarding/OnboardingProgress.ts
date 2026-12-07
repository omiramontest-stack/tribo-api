/**
 * Guía "Primeros pasos": cada paso se marca solo, a partir de datos reales del negocio
 * (no de clics), así la guía siempre refleja lo que de verdad ya hizo.
 */
export const ONBOARDING_STEP_IDS = [
  'createWallet',
  'issuePass',
  'sharePass',
  'firstScan',
  'locationAlerts',
  'firstCampaign',
  'inviteTeam',
] as const

export type OnboardingStepId = typeof ONBOARDING_STEP_IDS[number]

/** Hechos del negocio de los que se derivan los pasos. */
export interface OnboardingFacts {
  wallets: number
  passes: number
  sharedLinks: number
  scans: number
  geofences: number
  campaigns: number
  members: number
  /** Wallet más antigua: destino de los atajos de la guía. */
  firstWalletId: string | null
}

export interface OnboardingProgress {
  steps: Record<OnboardingStepId, boolean>
  completed: number
  total: number
  firstWalletId: string | null
}

/** Con el dueño ya hay 1 miembro: "invitar" se cumple a partir del segundo. */
const SOLO_MEMBER_COUNT = 1

export function computeOnboardingProgress(facts: OnboardingFacts): OnboardingProgress {
  const steps: Record<OnboardingStepId, boolean> = {
    createWallet: facts.wallets > 0,
    issuePass: facts.passes > 0,
    sharePass: facts.sharedLinks > 0,
    firstScan: facts.scans > 0,
    locationAlerts: facts.geofences > 0,
    firstCampaign: facts.campaigns > 0,
    inviteTeam: facts.members > SOLO_MEMBER_COUNT,
  }
  return {
    steps,
    completed: Object.values(steps).filter(Boolean).length,
    total: ONBOARDING_STEP_IDS.length,
    firstWalletId: facts.firstWalletId,
  }
}
