-- Support mode: empleados de Tribo pueden ver la plataforma como un cliente.
-- Aditivo: no modifica tablas existentes.

-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('support', 'superadmin');

-- CreateEnum
CREATE TYPE "SupportAccessMode" AS ENUM ('read_only', 'full');

-- CreateTable
CREATE TABLE "PlatformStaff" (
    "adminId" TEXT NOT NULL,
    "role" "StaffRole" NOT NULL DEFAULT 'support',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "PlatformStaff_pkey" PRIMARY KEY ("adminId")
);

-- CreateTable
CREATE TABLE "SupportSession" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "staffAdminId" TEXT NOT NULL,
    "targetAdminId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "mode" "SupportAccessMode" NOT NULL DEFAULT 'read_only',
    "reason" TEXT NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "SupportSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportAuditLog" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SupportSession_tokenHash_key" ON "SupportSession"("tokenHash");

-- CreateIndex
CREATE INDEX "SupportSession_staffAdminId_idx" ON "SupportSession"("staffAdminId");

-- CreateIndex
CREATE INDEX "SupportSession_organizationId_idx" ON "SupportSession"("organizationId");

-- CreateIndex
CREATE INDEX "SupportAuditLog_sessionId_idx" ON "SupportAuditLog"("sessionId");

-- AddForeignKey
ALTER TABLE "PlatformStaff" ADD CONSTRAINT "PlatformStaff_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "Admin"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportSession" ADD CONSTRAINT "SupportSession_staffAdminId_fkey" FOREIGN KEY ("staffAdminId") REFERENCES "Admin"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportSession" ADD CONSTRAINT "SupportSession_targetAdminId_fkey" FOREIGN KEY ("targetAdminId") REFERENCES "Admin"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportSession" ADD CONSTRAINT "SupportSession_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportAuditLog" ADD CONSTRAINT "SupportAuditLog_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "SupportSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
