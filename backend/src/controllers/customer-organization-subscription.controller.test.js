import assert from "node:assert/strict";
import test from "node:test";
import {
  denyCustomerOrganizationSubscriptionAccess
} from "./customer-organization-subscription.controller.js";

test("customer organisation subscription access is denied consistently", () => {
  const response = {
    statusCode: null,
    body: null,
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };

  denyCustomerOrganizationSubscriptionAccess({}, response);

  assert.equal(response.statusCode, 403);
  assert.deepEqual(response.body, {
    success: false,
    message: "Organisation subscription access is restricted to authorised organisation staff."
  });
});
