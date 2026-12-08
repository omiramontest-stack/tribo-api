import type { PassVoidingGateway } from '../../application/organization/ports.js'
import type { WalletRepository } from '../../domain/wallet/repository/WalletRepository.js'
import type { PassRepository } from '../../domain/pass/repository/PassRepository.js'
import { sendPassUpdateNotification } from '../apple/ApnsService.js'
import { voidGoogleWalletObject } from '../google/GoogleWalletService.js'
import { logger } from '../logger/logger.js'

/**
 * Apple: se marcan los pases como actualizados y se avisa a los iPhones; al descargar
 * el pase de nuevo, la API lo entrega con `voided: true`.
 * Google: el objeto pasa a estado EXPIRED (sección de pases vencidos).
 */
export class WalletPassVoidingGateway implements PassVoidingGateway {
  constructor(
    private readonly _walletRepository: WalletRepository,
    private readonly _passRepository: PassRepository,
  ) {}

  async voidPasses(organizationId: string): Promise<void> {
    const wallets = await this._walletRepository.findAll(organizationId)
    for (const wallet of wallets) {
      try {
        await this._passRepository.touchAllByWalletId(wallet.id)
        const [pushTokens, passes] = await Promise.all([
          this._passRepository.findAllPushTokensByWalletId(wallet.id),
          this._passRepository.findAllByWalletId(wallet.id),
        ])
        await sendPassUpdateNotification(pushTokens)
        await Promise.allSettled(passes.map(p => voidGoogleWalletObject(p.token)))
      } catch (err) {
        logger.error({ err, orgId: organizationId, walletId: wallet.id }, '[PassVoiding] failed for wallet')
      }
    }
  }
}
