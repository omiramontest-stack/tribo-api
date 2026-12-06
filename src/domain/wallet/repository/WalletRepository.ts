import type { WalletSettings } from '../entities/WalletSettings.js'
import type { Wallet } from '../entities/Wallet.js'

export interface WalletRepository {
  findAll(organizationId: string): Promise<Wallet[]>
  countByOrganizationId(organizationId: string): Promise<number>
  findById(id: string): Promise<Wallet | null>
  save(wallet: Wallet): Promise<Wallet>
  update(wallet: Wallet): Promise<Wallet>
  delete(id: string): Promise<void>
  /** Solo la configuración operativa: no toca el diseño ni dispara actualizaciones de pases. */
  updateSettings(id: string, settings: WalletSettings): Promise<Wallet>
}
