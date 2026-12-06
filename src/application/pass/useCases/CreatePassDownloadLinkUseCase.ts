import { randomUUID } from 'crypto'
import type { PassRepository } from '../../../domain/pass/repository/PassRepository.js'
import type { WalletRepository } from '../../../domain/wallet/repository/WalletRepository.js'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { PassEventRepository } from '../../../domain/analytics/repository/PassEventRepository.js'
import type { PassDownloadTokenRepository } from '../../../domain/pass/repository/PassDownloadTokenRepository.js'
import { AppError } from '../../common/AppError.js'
import { issueDownloadLink, type IssuedDownloadLink } from '../downloadLink.js'

export interface CreatePassDownloadLinkDto {
  token: string
  adminId: string
  organizationId: string
}

/**
 * Genera un link de descarga para mostrarlo como QR en el mostrador: el cliente lo
 * escanea con su celular y agrega el pase a Apple/Google Wallet. Alternativa a enviarlo
 * por WhatsApp o SMS. Generar uno nuevo invalida el anterior.
 */
export class CreatePassDownloadLinkUseCase {
  constructor(
    private readonly _passRepository: PassRepository,
    private readonly _walletRepository: WalletRepository,
    private readonly _orgRepository: OrganizationRepository,
    private readonly _passEventRepository: PassEventRepository,
    private readonly _downloadTokenRepository: PassDownloadTokenRepository,
  ) {}

  async run(dto: CreatePassDownloadLinkDto): Promise<IssuedDownloadLink> {
    const pass = await this._passRepository.findByToken(dto.token)
    if (!pass) throw new AppError('PASS_NOT_FOUND', 'Pass not found', 404)

    const wallet = await this._walletRepository.findById(pass.walletId)
    if (!wallet) throw new AppError('WALLET_NOT_FOUND', 'Wallet not found', 404)
    if (wallet.organizationId !== dto.organizationId) throw new AppError('FORBIDDEN', 'Forbidden', 403)

    const isMember = await this._orgRepository.isMember(dto.adminId, dto.organizationId)
    if (!isMember) throw new AppError('FORBIDDEN', 'Forbidden', 403)

    const link = await issueDownloadLink(this._downloadTokenRepository, pass, 'qr')

    await this._passEventRepository.save({
      id: randomUUID(),
      organizationId: dto.organizationId,
      walletId: pass.walletId,
      passId: pass.id,
      type: 'link_sent',
      metadata: { channel: 'qr' },
      createdBy: dto.adminId,
      createdAt: new Date().toISOString(),
    })

    return link
  }
}
