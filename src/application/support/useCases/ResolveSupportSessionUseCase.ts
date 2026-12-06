import type { SupportRepository } from '../../../domain/support/repository/SupportRepository.js'
import { isSupportSessionActive, type SupportSession } from '../../../domain/support/entities/SupportSession.js'
import type { UseCase } from '../../common/UseCase.js'
import { hashSupportToken } from '../supportToken.js'

/** Traduce el token de la cookie a una sesión vigente, o null si no existe / expiró / terminó. */
export class ResolveSupportSessionUseCase implements UseCase<string, SupportSession | null> {
  constructor(
    private readonly _supportRepo: SupportRepository,
    private readonly _now: () => Date = () => new Date(),
  ) {}

  async run(token: string): Promise<SupportSession | null> {
    const session = await this._supportRepo.findSessionByTokenHash(hashSupportToken(token))
    if (!session || !isSupportSessionActive(session, this._now())) return null
    return session
  }
}
