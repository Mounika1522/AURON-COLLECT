CREATE TABLE "PlatformAuditLog" (
    "id" TEXT NOT NULL,
    "platformAdminId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlatformAuditLog_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PlatformAuditLog_platformAdminId_fkey"
        FOREIGN KEY ("platformAdminId") REFERENCES "PlatformAdmin"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "PlatformAuditLog_platformAdminId_createdAt_idx"
    ON "PlatformAuditLog"("platformAdminId", "createdAt");
CREATE INDEX "PlatformAuditLog_createdAt_idx"
    ON "PlatformAuditLog"("createdAt");
CREATE INDEX "PlatformAuditLog_entityType_entityId_idx"
    ON "PlatformAuditLog"("entityType", "entityId");
CREATE INDEX "PlatformAuditLog_action_createdAt_idx"
    ON "PlatformAuditLog"("action", "createdAt");
