CREATE TABLE "OrganisationSettings" (
  "id" TEXT NOT NULL,
  "organisationId" TEXT NOT NULL,
  "legalName" TEXT,
  "gstin" TEXT,
  "taxDetails" TEXT,
  "businessEmail" TEXT,
  "businessPhone" TEXT,
  "website" TEXT,
  "registeredAddress" TEXT,
  "businessAddress" TEXT,
  "currency" TEXT NOT NULL DEFAULT 'INR (₹)',
  "fiscalYear" TEXT,
  "paymentTerms" TEXT,
  "escalationEnabled" BOOLEAN NOT NULL DEFAULT true,
  "escalationDays" INTEGER NOT NULL DEFAULT 15,
  "primaryColor" TEXT NOT NULL DEFAULT '#E50914',
  "secondaryColor" TEXT NOT NULL DEFAULT '#94A3B8',
  "sidebarColor" TEXT NOT NULL DEFAULT '#102038',
  "themeMode" TEXT NOT NULL DEFAULT 'dark',
  "logoStorageKey" TEXT,
  "setupComplete" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OrganisationSettings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrganisationSettings_organisationId_key"
  ON "OrganisationSettings"("organisationId");
CREATE INDEX "OrganisationSettings_gstin_idx"
  ON "OrganisationSettings"("gstin");

ALTER TABLE "OrganisationSettings"
  ADD CONSTRAINT "OrganisationSettings_organisationId_fkey"
  FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "OrganisationSettings" ("id", "organisationId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, "id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Organisation"
ON CONFLICT ("organisationId") DO NOTHING;
