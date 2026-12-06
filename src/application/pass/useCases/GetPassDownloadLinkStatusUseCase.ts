import type { PassRepository } from '../../../domain/pass/repository/PassRepository.js'
import type { WalletRepository } from '../../../domain/wallet/repository/WalletRepository.js'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { PassDownloadTokenRepository } from '../../../domain/pass/repository/PassDownloadTokenRepository.js'
import { resolveDownloadLinkStatus, type DownloadLinkStatus } from '../../../domain/pass/downloadLinkStatus.js'
import { AppError } from '../../common/AppError.js'

export interface GetPassDownloadLinkStatusDto {
  token: string
  linkToken: string
  adminId: string
  organizationId: string
}

export interface PassDownloadLinkStatus {
  status: DownloadLinkStatus
  expiresAt: string
}

/** Permite al panel saber si el cliente ya descargó el pase con el QR mostrado. */
export class GetPassDownloadLinkStatusUseCase {
  constructor(
    private readonly _passRepository: PassRepository,
    private readonly _walletRepository: WalletRepository,
    private readonly _orgRepository: OrganizationRepository,
    private readonly _downloadTokenRepository: PassDownloadTokenRepository,
  ) {}

  async run(dto: GetPassDownloadLinkStatusDto): Promise<PassDownloadLinkStatus> {
    const pass = await this._passRepository.findByToken(dto.token)
    if (!pass) throw new AppError('PASS_NOT_FOUND', 'Pass not found', 404)

    const wallet = await this._walletRepository.findById(pass.walletId)
    if (!wallet) throw new AppError('WALLET_NOT_FOUND', 'Wallet not found', 404)
    if (wallet.organizationId !== dto.organizationId) throw new AppError('FORBIDDEN', 'Forbidden', 403)

    const isMember = await this._orgRepository.isMember(dto.adminId, dto.organizationId)
    if (!isMember) throw new AppError('FORBIDDEN', 'Forbidden', 403)

    const link = await this._downloadTokenRepository.findByToken(dto.linkToken)
    // Un link de otro pase se responde igual que uno inexistente (no revela su existencia).
    if (!link || link.passId !== pass.id) throw new AppError('LINK_NOT_FOUND', 'Download link not found', 404)

    const latest = await this._downloadTokenRepository.findLatestByPassId(pass.id)
    return {
      status: resolveDownloadLinkStatus(link, latest?.id ?? null),
      expiresAt: link.expiresAt,
    }
  }
}
