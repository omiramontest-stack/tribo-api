import type { MessagingSessionGateway } from '../../application/organization/ports.js'
import type { WhatsAppSessionManager } from './WhatsAppSessionManager.js'
import { logger } from '../logger/logger.js'

/** Cierra la sesión de WhatsApp de un negocio sin interrumpir a quien lo pide. */
export class WhatsAppMessagingGateway implements MessagingSessionGateway {
  constructor(private readonly _manager: WhatsAppSessionManager) {}

  async disconnect(organizationId: string): Promise<void> {
    try {
      await this._manager.disconnect(organizationId)
    } catch (err) {
      logger.error({ err, orgId: organizationId }, '[WhatsApp] disconnect on archive failed')
    }
  }
}
