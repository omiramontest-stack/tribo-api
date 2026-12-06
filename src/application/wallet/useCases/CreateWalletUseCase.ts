import { randomUUID } from 'crypto'
import { DEFAULT_WALLET_SETTINGS } from '../../../domain/wallet/entities/WalletSettings.js'
import type { WalletRepository } from '../../../domain/wallet/repository/WalletRepository.js'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { Wallet } from '../../../domain/wallet/entities/Wallet.js'
import type { UseCase } from '../../common/UseCase.js'
import type { CreateWalletDto } from '../dto/CreateWalletDto.js'
import { AppError } from '../../common/AppError.js'
import { assertThemeContrast } from '../utils/assertThemeContrast.js'

export class CreateWalletUseCase implements UseCase<CreateWalletDto, Wallet> {
  constructor(
    private readonly _walletRepository: WalletRepository,
    private readonly _orgRepository: OrganizationRepository,
  ) {}

  async run(dto: CreateWalletDto): Promise<Wallet> {
    const role = await this._orgRepository.getMemberRole(dto.adminId, dto.organizationId)
    if (!role || role === 'staff') throw new AppError('FORBIDDEN', 'Only owners and admins can create wallets', 403)

    assertThemeContrast(dto.theme, dto.primaryColor)

    const wallet: Wallet = {
      id: randomUUID(),
      organizationId: dto.organizationId,
      type: dto.type,
      businessName: dto.businessName,
      logoUrl: dto.logoUrl ?? null,
      primaryColor: dto.primaryColor,
      accentColor: dto.accentColor,
      description: dto.description,
      rules: dto.rules,
      businessRules: dto.businessRules ?? null,
      theme: dto.theme ?? null,
      settings: { ...DEFAULT_WALLET_SETTINGS },
      createdAt: new Date().toISOString(),
      deletedAt: null,
    }
    return this._walletRepository.save(wallet)
  }
}
