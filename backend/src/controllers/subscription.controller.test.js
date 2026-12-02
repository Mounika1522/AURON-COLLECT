import assert from "node:assert/strict";
import test from "node:test";
import {
  approvePlanConfiguration,
  createSubscriptionPlan,
  getPlanConfigurations,
  updatePlanConfiguration,
} from "./subscription.controller.js";

const invoke = async (handler) => {
  const result = { status: null, body: null };
  const response = {
    status(status) {
      result.status = status;
      return this;
    },
    json(body) {
      result.body = body;
      return this;
    },
  };
  await handler(
    {
      user: { userId: "legacy-staff", role: "SUPER_ADMIN" },
      body: {},
      params: { code: "STARTER" },
    },
    response,
  );
  return result;
};

test("legacy staff SUPER_ADMIN cannot access global plan configuration", async () => {
  const handlers = [
    getPlanConfigurations,
    createSubscriptionPlan,
    updatePlanConfiguration,
    approvePlanConfiguration,
  ];

  for (const handler of handlers) {
    const result = await invoke(handler);
    assert.equal(result.status, 403);
    assert.equal(
      result.body.message,
      "Platform Admin plan-management permission is required.",
    );
  }
});
