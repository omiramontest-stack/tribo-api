import type { Wallet } from '../../domain/wallet/entities/Wallet.js'
import { standardWalletTerms, walletTerms } from '../../domain/wallet/walletTerms.js'

/**
 * Wallet tal como la ve el cliente HTTP: agrega los términos que se muestran en el pase
 * (`terms`) y los estándar de su tipo (`standardTerms`) para que el editor los ofrezca.
 */
export function presentWallet<T extends Wallet>(wallet: T): T & { terms: string; standardTerms: string } {
  return { ...wallet, terms: walletTerms(wallet), standardTerms: standardWalletTerms(wallet) }
}
