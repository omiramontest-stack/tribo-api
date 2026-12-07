import type { OnboardingRepository } from '../../../domain/onboarding/OnboardingRepository.js'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import { computeOnboardingProgress, type OnboardingProgress } from '../../../domain/onboarding/OnboardingProgress.js'
import { AppError } from '../../common/AppError.js'

export class GetOnboardingProgressUseCase {
  constructor(
    private readonly _onboardingRepository: OnboardingRepository,
    private readonly _orgRepository: OrganizationRepository,
  ) {}

  async run(dto: { organizationId: string; adminId: string }): Promise<OnboardingProgress> {
    if (!(await this._orgRepository.isMember(dto.adminId, dto.organizationId))) throw new AppError('FORBIDDEN', 'Forbidden', 403)
    return computeOnboardingProgress(await this._onboardingRepository.facts(dto.organizationId))
  }
}
