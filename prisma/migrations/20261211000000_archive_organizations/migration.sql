-- Archivar negocios (soft delete): "deletedAt" ya existe y es la fecha de archivado.
-- Columnas nuevas y opcionales: ningún negocio existente cambia.
ALTER TABLE "Organization" ADD COLUMN "archivedBy" TEXT;
ALTER TABLE "Organization" ADD COLUMN "archiveReason" TEXT;
