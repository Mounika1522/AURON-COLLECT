CREATE TABLE "PlatformSettings" (
    "id" TEXT NOT NULL DEFAULT 'platform',
    "companyName" VARCHAR(160),
    "productName" VARCHAR(100),
    "companyAddress" VARCHAR(500),
    "officialContactEmail" VARCHAR(254),
    "officialContactPhone" VARCHAR(32),
    "website" VARCHAR(2048),
    "tagline" VARCHAR(240),
    "footerText" VARCHAR(240),
    "primaryColor" VARCHAR(7),
    "secondaryColor" VARCHAR(7),
    "platformTheme" VARCHAR(16),
    "defaultTimezone" VARCHAR(80),
    "dateFormat" VARCHAR(20),
    "numberFormat" VARCHAR(20),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformSettings_pkey" PRIMARY KEY ("id")
);
