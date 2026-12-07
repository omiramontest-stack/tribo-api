-- Plan compartido: un negocio paga y otros se incluyen en su plan.
-- Cupo de negocios por plan: prueba 1, Base 2, Pro 5.
ALTER TABLE "Plan" ADD COLUMN "maxOrganizations" INTEGER NOT NULL DEFAULT 1;
UPDATE "Plan" SET "maxOrganizations" = 2 WHERE "slug" = 'base';
UPDATE "Plan" SET "maxOrganizations" = 5 WHERE "slug" = 'pro';

-- NULL = el negocio paga su propio plan (todos los negocios existentes: nada cambia).
ALTER TABLE "Organization" ADD COLUMN "billingOrganizationId" TEXT;
ALTER TABLE "Organization" ADD CONSTRAINT "Organization_billingOrganizationId_fkey"
  FOREIGN KEY ("billingOrganizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Organization_billingOrganizationId_idx" ON "Organization"("billingOrganizationId");
