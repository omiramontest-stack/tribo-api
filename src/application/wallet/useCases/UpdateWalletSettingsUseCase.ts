import type { WalletRepository } from '../../../domain/wallet/repository/WalletRepository.js'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { Wallet } from '../../../domain/wallet/entities/Wallet.js'
import { resolveWalletSettings, type WalletSettings } from '../../../domain/wallet/entities/WalletSettings.js'
import { AppError } from '../../common/AppError.js'

export interface UpdateWalletSettingsDto {
  walletId: string
  organizationId: string
  adminId: string
  /** Campos a cambiar; lo que no se envía conserva su valor actual. */
  changes: Partial<WalletSettings>
}

/**
 * Cambia la configuración operativa de una wallet (escaneo y ganancias). No toca el
 * diseño, así que no envía actualizaciones a los pases instalados.
 */
export class UpdateWalletSettingsUseCase {
  constructor(
    private readonly _walletRepository: WalletRepository,
    private readonly _orgRepository: OrganizationRepository,
  ) {}

  async run(dto: UpdateWalletSettingsDto): Promise<Wallet> {
    const role = await this._orgRepository.getMemberRole(dto.adminId, dto.organizationId)
    if (!role || role === 'staff') throw new AppError('FORBIDDEN', 'Only owners and admins can update wallets', 403)

    const wallet = await this._walletRepository.findById(dto.walletId)
    if (!wallet || wallet.organizationId !== dto.organizationId) throw new AppError('WALLET_NOT_FOUND', 'Wallet not found', 404)

    const settings = resolveWalletSettings({ ...wallet.settings, ...dto.changes })
    return this._walletRepository.updateSettings(wallet.id, settings)
  }
}
