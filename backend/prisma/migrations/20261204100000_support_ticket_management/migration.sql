CREATE TABLE "SupportTicket" (
    "id" TEXT NOT NULL,
    "ticketNumber" VARCHAR(32) NOT NULL,
    "organisationId" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "assignedAdminId" TEXT,
    "subject" VARCHAR(180) NOT NULL,
    "description" TEXT NOT NULL,
    "category" VARCHAR(48) NOT NULL,
    "priority" VARCHAR(16) NOT NULL DEFAULT 'MEDIUM',
    "status" VARCHAR(32) NOT NULL DEFAULT 'OPEN',
    "resolvedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SupportTicket_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SupportTicket_organisationId_fkey"
        FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SupportTicket_requesterId_fkey"
        FOREIGN KEY ("requesterId") REFERENCES "User"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SupportTicket_assignedAdminId_fkey"
        FOREIGN KEY ("assignedAdminId") REFERENCES "PlatformAdmin"("id")
        ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "SupportTicket_category_check"
        CHECK ("category" IN (
            'TECHNICAL_SUPPORT',
            'BILLING_SUBSCRIPTION',
            'PAYMENT_ISSUES',
            'INVOICE_ISSUES',
            'ACCOUNT_ACCESS',
            'FEATURE_REQUEST',
            'OTHER'
        )),
    CONSTRAINT "SupportTicket_priority_check"
        CHECK ("priority" IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
    CONSTRAINT "SupportTicket_status_check"
        CHECK ("status" IN (
            'OPEN',
            'IN_PROGRESS',
            'WAITING_FOR_BUSINESS',
            'RESOLVED',
            'CLOSED'
        )),
    CONSTRAINT "SupportTicket_subject_nonempty_check"
        CHECK (LENGTH(BTRIM("subject")) > 0),
    CONSTRAINT "SupportTicket_description_nonempty_check"
        CHECK (LENGTH(BTRIM("description")) > 0)
);

CREATE UNIQUE INDEX "SupportTicket_ticketNumber_key" ON "SupportTicket"("ticketNumber");
CREATE INDEX "SupportTicket_organisationId_status_updatedAt_idx"
    ON "SupportTicket"("organisationId", "status", "updatedAt");
CREATE INDEX "SupportTicket_requesterId_createdAt_idx"
    ON "SupportTicket"("requesterId", "createdAt");
CREATE INDEX "SupportTicket_assignedAdminId_status_updatedAt_idx"
    ON "SupportTicket"("assignedAdminId", "status", "updatedAt");
CREATE INDEX "SupportTicket_status_priority_updatedAt_idx"
    ON "SupportTicket"("status", "priority", "updatedAt");
CREATE INDEX "SupportTicket_createdAt_idx" ON "SupportTicket"("createdAt");

CREATE TABLE "SupportTicketMessage" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "businessAuthorId" TEXT,
    "adminAuthorId" TEXT,
    "body" TEXT NOT NULL,
    "isInternal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SupportTicketMessage_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SupportTicketMessage_ticketId_fkey"
        FOREIGN KEY ("ticketId") REFERENCES "SupportTicket"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SupportTicketMessage_businessAuthorId_fkey"
        FOREIGN KEY ("businessAuthorId") REFERENCES "User"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SupportTicketMessage_adminAuthorId_fkey"
        FOREIGN KEY ("adminAuthorId") REFERENCES "PlatformAdmin"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SupportTicketMessage_author_check"
        CHECK (
            ("businessAuthorId" IS NOT NULL AND "adminAuthorId" IS NULL AND NOT "isInternal")
            OR ("businessAuthorId" IS NULL AND "adminAuthorId" IS NOT NULL)
        ),
    CONSTRAINT "SupportTicketMessage_body_nonempty_check"
        CHECK (LENGTH(BTRIM("body")) > 0)
);

CREATE INDEX "SupportTicketMessage_ticketId_createdAt_idx"
    ON "SupportTicketMessage"("ticketId", "createdAt");
CREATE INDEX "SupportTicketMessage_businessAuthorId_createdAt_idx"
    ON "SupportTicketMessage"("businessAuthorId", "createdAt");
CREATE INDEX "SupportTicketMessage_adminAuthorId_createdAt_idx"
    ON "SupportTicketMessage"("adminAuthorId", "createdAt");

CREATE TABLE "SupportTicketActivity" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "actorType" VARCHAR(24) NOT NULL,
    "businessActorId" TEXT,
    "adminActorId" TEXT,
    "action" VARCHAR(48) NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SupportTicketActivity_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SupportTicketActivity_ticketId_fkey"
        FOREIGN KEY ("ticketId") REFERENCES "SupportTicket"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SupportTicketActivity_businessActorId_fkey"
        FOREIGN KEY ("businessActorId") REFERENCES "User"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SupportTicketActivity_adminActorId_fkey"
        FOREIGN KEY ("adminActorId") REFERENCES "PlatformAdmin"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SupportTicketActivity_actor_check"
        CHECK (
            ("actorType" = 'BUSINESS_USER' AND "businessActorId" IS NOT NULL AND "adminActorId" IS NULL)
            OR ("actorType" = 'PLATFORM_ADMIN' AND "businessActorId" IS NULL AND "adminActorId" IS NOT NULL)
        )
);

CREATE INDEX "SupportTicketActivity_ticketId_createdAt_idx"
    ON "SupportTicketActivity"("ticketId", "createdAt");
CREATE INDEX "SupportTicketActivity_businessActorId_createdAt_idx"
    ON "SupportTicketActivity"("businessActorId", "createdAt");
CREATE INDEX "SupportTicketActivity_adminActorId_createdAt_idx"
    ON "SupportTicketActivity"("adminActorId", "createdAt");

CREATE TABLE "SupportTicketEmailAttempt" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "eventType" VARCHAR(48) NOT NULL,
    "recipientType" VARCHAR(24) NOT NULL,
    "recipientId" TEXT,
    "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    "errorCode" VARCHAR(48),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "providerMessageId" TEXT,
    "attemptedAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SupportTicketEmailAttempt_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SupportTicketEmailAttempt_ticketId_fkey"
        FOREIGN KEY ("ticketId") REFERENCES "SupportTicket"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SupportTicketEmailAttempt_status_check"
        CHECK ("status" IN ('PENDING', 'SENT', 'FAILED', 'SKIPPED')),
    CONSTRAINT "SupportTicketEmailAttempt_recipientType_check"
        CHECK ("recipientType" IN ('BUSINESS_USER', 'PLATFORM_ADMIN')),
    CONSTRAINT "SupportTicketEmailAttempt_eventType_check"
        CHECK ("eventType" IN (
            'TICKET_CREATED',
            'ADMIN_REPLY',
            'BUSINESS_REPLY',
            'TICKET_ASSIGNED',
            'STATUS_CHANGED',
            'TICKET_RESOLVED'
        )),
    CONSTRAINT "SupportTicketEmailAttempt_attemptCount_nonnegative_check"
        CHECK ("attemptCount" >= 0)
);

CREATE INDEX "SupportTicketEmailAttempt_ticketId_createdAt_idx"
    ON "SupportTicketEmailAttempt"("ticketId", "createdAt");
CREATE INDEX "SupportTicketEmailAttempt_status_createdAt_idx"
    ON "SupportTicketEmailAttempt"("status", "createdAt");
CREATE INDEX "SupportTicketEmailAttempt_recipientType_recipientId_createdAt_idx"
    ON "SupportTicketEmailAttempt"("recipientType", "recipientId", "createdAt");
