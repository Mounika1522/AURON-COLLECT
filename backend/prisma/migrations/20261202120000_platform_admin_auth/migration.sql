CREATE TABLE "PlatformAdmin" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
    "mfaSecretEncrypted" TEXT,
    "mfaLastTotpCounter" BIGINT,
    "sessionVersion" INTEGER NOT NULL DEFAULT 0,
    "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "role" TEXT NOT NULL DEFAULT 'PLATFORM_ADMIN',
    "permissions" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformAdmin_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PlatformAdmin_email_normalized_check"
        CHECK ("email" = LOWER(BTRIM("email"))),
    CONSTRAINT "PlatformAdmin_permissions_array_check"
        CHECK (jsonb_typeof("permissions") = 'array'),
    CONSTRAINT "PlatformAdmin_sessionVersion_nonnegative_check"
        CHECK ("sessionVersion" >= 0),
    CONSTRAINT "PlatformAdmin_failedLoginAttempts_nonnegative_check"
        CHECK ("failedLoginAttempts" >= 0),
    CONSTRAINT "PlatformAdmin_mfaSecret_required_check"
        CHECK (NOT "mfaEnabled" OR "mfaSecretEncrypted" IS NOT NULL)
);

CREATE UNIQUE INDEX "PlatformAdmin_email_key" ON "PlatformAdmin"("email");
CREATE INDEX "PlatformAdmin_isActive_idx" ON "PlatformAdmin"("isActive");
CREATE INDEX "PlatformAdmin_lockedUntil_idx" ON "PlatformAdmin"("lockedUntil");

CREATE TABLE "PlatformAdminSession" (
    "id" TEXT NOT NULL,
    "platformAdminId" TEXT NOT NULL,
    "sessionIdentifierHash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'AUTHENTICATED',
    "pendingMfaSecretEncrypted" TEXT,
    "mfaAttempts" INTEGER NOT NULL DEFAULT 0,
    "mfaVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    CONSTRAINT "PlatformAdminSession_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PlatformAdminSession_platformAdminId_fkey"
        FOREIGN KEY ("platformAdminId") REFERENCES "PlatformAdmin"("id")
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PlatformAdminSession_purpose_check"
        CHECK ("purpose" IN ('AUTHENTICATED', 'MFA_ENROLLMENT')),
    CONSTRAINT "PlatformAdminSession_mfaAttempts_nonnegative_check"
        CHECK ("mfaAttempts" >= 0),
    CONSTRAINT "PlatformAdminSession_mfa_state_check"
        CHECK (
            ("purpose" = 'MFA_ENROLLMENT' AND "mfaVerifiedAt" IS NULL)
            OR ("purpose" = 'AUTHENTICATED' AND "mfaVerifiedAt" IS NOT NULL)
        ),
    CONSTRAINT "PlatformAdminSession_identifier_hash_check"
        CHECK ("sessionIdentifierHash" ~ '^[0-9a-f]{64}$')
);

CREATE UNIQUE INDEX "PlatformAdminSession_sessionIdentifierHash_key"
    ON "PlatformAdminSession"("sessionIdentifierHash");
CREATE INDEX "PlatformAdminSession_platformAdminId_expiresAt_idx"
    ON "PlatformAdminSession"("platformAdminId", "expiresAt");
CREATE INDEX "PlatformAdminSession_expiresAt_idx"
    ON "PlatformAdminSession"("expiresAt");
CREATE INDEX "PlatformAdminSession_platformAdminId_revokedAt_expiresAt_idx"
    ON "PlatformAdminSession"("platformAdminId", "revokedAt", "expiresAt");

CREATE TABLE "PlatformAdminRecoveryCode" (
    "id" TEXT NOT NULL,
    "platformAdminId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usedAt" TIMESTAMP(3),
    CONSTRAINT "PlatformAdminRecoveryCode_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PlatformAdminRecoveryCode_platformAdminId_fkey"
        FOREIGN KEY ("platformAdminId") REFERENCES "PlatformAdmin"("id")
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PlatformAdminRecoveryCode_hash_check"
        CHECK ("codeHash" ~ '^[0-9a-f]{64}$')
);

CREATE UNIQUE INDEX "PlatformAdminRecoveryCode_codeHash_key"
    ON "PlatformAdminRecoveryCode"("codeHash");
CREATE INDEX "PlatformAdminRecoveryCode_platformAdminId_usedAt_idx"
    ON "PlatformAdminRecoveryCode"("platformAdminId", "usedAt");
