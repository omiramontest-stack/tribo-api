import type { VoidArchivedOrganizationPassesUseCase } from '../../../application/organization/useCases/VoidArchivedOrganizationPassesUseCase.js'
import { logger } from '../../logger/logger.js'

/** Cada cuánto se buscan negocios con la gracia vencida (no hace falta precisión de minutos). */
const INTERVAL_MS = 6 * 60 * 60 * 1000

/**
 * Anula los pases de negocios archivados cuya gracia venció. Seguro con varias
 * instancias: cada negocio se reclama con un UPDATE condicional antes de procesarlo.
 */
export class ArchivedPassesWorker {
  private _timer: NodeJS.Timeout | null = null
  private _running = false

  constructor(private readonly _voidPasses: VoidArchivedOrganizationPassesUseCase) {}

  start(): void {
    if (this._timer) return
    this._timer = setInterval(() => { void this._tick() }, INTERVAL_MS)
    void this._tick()
    logger.info({ intervalMs: INTERVAL_MS }, '[ArchivedPassesWorker] started')
  }

  stop(): void {
    if (this._timer) clearInterval(this._timer)
    this._timer = null
    logger.info('[ArchivedPassesWorker] stopped')
  }

  private async _tick(): Promise<void> {
    if (this._running) return
    this._running = true
    try {
      const voided = await this._voidPasses.run()
      if (voided) logger.info({ organizations: voided }, '[ArchivedPassesWorker] passes voided')
    } catch (err) {
      logger.error({ err }, '[ArchivedPassesWorker] tick error')
    } finally {
      this._running = false
    }
  }
}
