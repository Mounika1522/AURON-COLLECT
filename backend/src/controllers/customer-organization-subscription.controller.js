export const denyCustomerOrganizationSubscriptionAccess = (_req, res) =>
  res.status(403).json({
    success: false,
    message: "Organisation subscription access is restricted to authorised organisation staff."
  });
