import type { Wallet } from '../../../domain/wallet/entities/Wallet.js'
import type { Pass } from '../../../domain/pass/entities/Pass.js'
import type { GiftCardData } from '../../../domain/pass/entities/PassData.js'
import type { GiftCardRules } from '../../../domain/wallet/entities/WalletRules.js'
import type { Geofence } from '../../../domain/wallet/entities/Geofence.js'
import { buildBasePassJson, type PassBuilder } from './PassBuilder.js'
import { buildGradientStripSet } from '../assets/GradientStripGenerator.js'
import { txBackFields, businessRulesBackField, campaignMessageBackField, fullName, formatCurrency, formatDate, type RecentTransaction } from '../utils/passFieldUtils.js'

/**
 * Gift card: el saldo aparece una sola vez, grande sobre la franja. El encabezado (lo que
 * se ve con los pases apilados) solo lleva el vencimiento si existe, y la carga inicial
 * va al reverso junto con el historial.
 */
export class GiftCardPassBuilder implements PassBuilder {
  buildJson(wallet: Wallet, pass: Pass, txs: RecentTransaction[], geofences?: Geofence[]): object {
    const base = buildBasePassJson(wallet, pass, geofences)
    const rules = wallet.rules as GiftCardRules
    const data = pass.data as GiftCardData

    const expiresOn = data.expiresAt ? formatDate(data.expiresAt) : null

    return {
      ...base,
      storeCard: {
        headerFields: expiresOn ? [{ key: 'expires', label: 'VENCE', value: expiresOn }] : [],
        primaryFields: [
          { key: 'balance', label: 'Saldo disponible', value: formatCurrency(data.currentBalance, rules.currency), changeMessage: 'Tu saldo disponible es de %@' },
        ],
        secondaryFields: [
          { key: 'name', label: 'Titular', value: fullName(pass.firstName, pass.lastName) },
        ],
        backFields: [
          { key: 'info',           label: 'Cómo usar',     value: 'Presenta este código QR para pagar con tu saldo. Puedes recargarla en el negocio.' },
          { key: 'initial',        label: 'Carga inicial', value: formatCurrency(data.initialBalance, rules.currency) },
          { key: 'expires_detail', label: 'Vencimiento',   value: expiresOn ?? 'Sin vencimiento' },
          ...txBackFields(txs),
          ...businessRulesBackField(wallet.businessRules),
          ...campaignMessageBackField(data as unknown as Record<string, unknown>),
        ],
      },
    }
  }

  async buildAssets(wallet: Wallet): Promise<Record<string, Buffer>> {
    return buildGradientStripSet(wallet.primaryColor, wallet.accentColor)
  }
}
