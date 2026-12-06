import type { SupportRepository } from '../../../domain/support/repository/SupportRepository.js'
import { isSupportSessionActive } from '../../../domain/support/entities/SupportSession.js'
import type { UseCase } from '../../common/UseCase.js'
import { hashSupportToken } from '../supportToken.js'

/** Idempotente: terminar una sesión inexistente o ya terminada no es un error. */
export class EndSupportSessionUseCase implements UseCase<string, void> {
  constructor(
    private readonly _supportRepo: SupportRepository,
    private readonly _now: () => Date = () => new Date(),
  ) {}

  async run(token: string): Promise<void> {
    const session = await this._supportRepo.findSessionByTokenHash(hashSupportToken(token))
    if (!session || !isSupportSessionActive(session, this._now())) return
    await this._supportRepo.endSession(session.id, this._now())
  }
}
