const validateAuditEvent = (event) => {
  if (
    !event ||
    typeof event.platformAdminId !== "string" ||
    !event.platformAdminId.trim() ||
    typeof event.action !== "string" ||
    !event.action.trim() ||
    typeof event.entityType !== "string" ||
    !event.entityType.trim()
  ) {
    throw new TypeError("A platform admin, action, and entity type are required.");
  }
};

export const writePlatformAuditLog = async (tx, event) => {
  validateAuditEvent(event);
  if (typeof tx?.platformAuditLog?.create !== "function") {
    throw new TypeError("A transaction client is required to write a platform audit log.");
  }

  return tx.platformAuditLog.create({
    data: {
      platformAdminId: event.platformAdminId,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId || null,
      ...(event.metadata === undefined ? {} : { metadata: event.metadata }),
    },
  });
};

export const runAuditedPlatformMutation = (db, event, mutation) => {
  validateAuditEvent(event);
  if (typeof db?.$transaction !== "function" || typeof mutation !== "function") {
    throw new TypeError("A database transaction and mutation are required.");
  }

  return db.$transaction(async (tx) => {
    const result = await mutation(tx);
    await writePlatformAuditLog(tx, {
      ...event,
      entityId:
        event.entityId ||
        (typeof result?.id === "string" ? result.id : null),
    });
    return result;
  });
};
