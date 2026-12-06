-- Support mode — fase 2 y 3. Aditivo.

-- Consentimiento: el cliente puede desactivar el acceso del equipo de Tribo.
ALTER TABLE "Organization" ADD COLUMN "allowSupportAccess" BOOLEAN NOT NULL DEFAULT true;

-- Atribución: qué empleado de Tribo generó el registro durante una sesión de soporte.
ALTER TABLE "PassEvent" ADD COLUMN "actedByStaffId" TEXT;
ALTER TABLE "CashbackTransaction" ADD COLUMN "actedByStaffId" TEXT;
ALTER TABLE "Campaign" ADD COLUMN "actedByStaffId" TEXT;
