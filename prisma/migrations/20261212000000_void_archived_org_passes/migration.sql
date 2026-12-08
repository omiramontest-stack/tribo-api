-- Al vencer la gracia de un negocio archivado sus pases se anulan en Apple/Google Wallet.
ALTER TABLE "Organization" ADD COLUMN "passesVoidedAt" TIMESTAMP(3);
