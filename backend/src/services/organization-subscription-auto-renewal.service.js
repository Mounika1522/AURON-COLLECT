import { Prisma } from "@prisma/client";
import prisma from "../config/prisma.js";
import { writePlatformAuditLog } from "./platform-admin-audit.service.js";

const DISABLEABLE_STATUSES = ["ACTIVE", "SCHEDULED", "PAST_DUE"];

export const disableOrganizationAutoRenew = async ({
  db = prisma,
  subscriptionId,
  organisationId,
  actorUserId,
  platformAdminId,
  requireEnabled = false,
}) =>
  db.$transaction(
    async (tx) => {
      const current = await tx.subscription.findFirst({
        where: {
          id: subscriptionId,
          ...(organisationId ? { organisationId } : {}),
          status: { in: DISABLEABLE_STATUSES },
        },
        select: {
          id: true,
          organisationId: true,
          status: true,
          autoRenew: true,
          autoRenewRequested: true,
        },
      });
      if (!current) return { status: "NOT_FOUND" };
      if (
        requireEnabled &&
        !current.autoRenew &&
        !current.autoRenewRequested
      ) {
        return { status: "NOT_ENABLED" };
      }

      const update = await tx.subscription.updateMany({
        where: {
          id: current.id,
          organisationId: current.organisationId,
          status: current.status,
          autoRenew: current.autoRenew,
          autoRenewRequested: current.autoRenewRequested,
        },
        data: {
          autoRenew: false,
          autoRenewRequested: false,
          nextRenewalDate: null,
          lastRenewalStatus: "DISABLED",
        },
      });
      if (update.count !== 1) return { status: "CONFLICT" };

      const subscription = await tx.subscription.findUnique({
        where: { id: current.id },
        select: {
          id: true,
          organisationId: true,
          status: true,
          startsAt: true,
          endsAt: true,
          autoRenew: true,
          autoRenewRequested: true,
          nextRenewalDate: true,
          lastRenewalStatus: true,
        },
      });

      if (platformAdminId) {
        await writePlatformAuditLog(tx, {
          platformAdminId,
          action: "SUBSCRIPTION_AUTO_RENEW_DISABLED",
          entityType: "SUBSCRIPTION",
          entityId: current.id,
          metadata: {
            organisationId: current.organisationId,
            previousAutoRenew: current.autoRenew,
            previousAutoRenewRequested: current.autoRenewRequested,
          },
        });
      } else {
        await tx.auditLog.create({
          data: {
            organisationId: current.organisationId,
            actorUserId,
            action: "ORGANIZATION_SUBSCRIPTION_AUTO_RENEW_DISABLED",
            entityType: "Subscription",
            entityId: current.id,
          },
        });
      }

      return { status: "DISABLED", subscription };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
