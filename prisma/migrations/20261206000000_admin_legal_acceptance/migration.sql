-- Evidencia de aceptación de Términos y Aviso de Privacidad (columnas opcionales:
-- las cuentas existentes quedan en NULL, sin cambios).
ALTER TABLE "Admin" ADD COLUMN "legalVersionAccepted" TEXT;
ALTER TABLE "Admin" ADD COLUMN "legalAcceptedAt" TIMESTAMP(3);
