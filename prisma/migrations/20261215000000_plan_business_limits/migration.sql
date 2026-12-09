-- Negocios por plan: Base no incluye multi-negocio (1) y Pro incluye hasta 3.
-- Las wallets del plan pasan a ser un cupo compartido entre sus negocios (lo aplica la
-- API). Quien ya tenga más negocios conserva los existentes; solo no podrá agregar más.
UPDATE "Plan" SET "maxOrganizations" = 1 WHERE "slug" = 'base';
UPDATE "Plan" SET "maxOrganizations" = 3 WHERE "slug" = 'pro';
