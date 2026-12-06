-- Tablero de analítica personalizado por miembro (secciones agregadas). NULL = vista clásica.
ALTER TABLE "OrganizationMember" ADD COLUMN "analyticsLayout" JSONB;
