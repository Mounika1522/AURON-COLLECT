ALTER TABLE "Organisation"
    ADD COLUMN "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN "suspendedAt" TIMESTAMP(3),
    ADD COLUMN "suspensionReason" VARCHAR(500);

ALTER TABLE "Organisation"
    ADD CONSTRAINT "Organisation_status_check"
        CHECK ("status" IN ('ACTIVE', 'SUSPENDED')),
    ADD CONSTRAINT "Organisation_suspension_state_check"
        CHECK (
            (
                "status" = 'ACTIVE'
                AND "suspendedAt" IS NULL
                AND "suspensionReason" IS NULL
            )
            OR
            (
                "status" = 'SUSPENDED'
                AND "suspendedAt" IS NOT NULL
                AND (
                    "suspensionReason" IS NULL
                    OR CHAR_LENGTH(BTRIM("suspensionReason")) > 0
                )
            )
        );

CREATE INDEX "Organisation_status_createdAt_idx"
    ON "Organisation"("status", "createdAt");

CREATE INDEX "Organisation_createdAt_idx"
    ON "Organisation"("createdAt");
