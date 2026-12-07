import type { OnboardingFacts } from './OnboardingProgress.js'

export interface OnboardingRepository {
  facts(organizationId: string): Promise<OnboardingFacts>
}
