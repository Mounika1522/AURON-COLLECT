import assert from "node:assert/strict";
import test from "node:test";
import {
  markRenewalFailed,
  runDueAutoRenewals
} from "./subscription-auto-renewal.scheduler.js";

const now = new Date("2026-11-30T10:00:00.000Z");
const staleUpdatedAt = new Date(now.getTime() - 31 * 60 * 1000);

const makeRenewalContext = (
  providerPayments,
  createRecurringPayment = async () => {
    throw Object.assign(new Error("response timed out"), { code: "ETIMEDOUT" });
  },
  providerOrderStatus = "created"
) => {
  const payment = {
    id: "billing-payment-renewal",
    status: "PROCESSING",
    updatedAt: staleUpdatedAt,
    organisationId: "org-1",
    planId: "plan-1",
    billingCycle: "MONTHLY",
    amount: "999.00",
    currency: "INR",
    razorpayOrderId: "order_test_renewal",
    razorpayCustomerId: "customer_test_1",
    razorpayTokenId: "token_test_1",
    paymentMethod: "card",
    renewalSourceSubscriptionId: "subscription-1"
  };
  const subscription = {
    id: "subscription-1",
    organisationId: "org-1",
    planId: "plan-1",
    plan: { id: "plan-1", code: "STARTER", name: "Starter" },
    payment: { customerId: null },
    status: "ACTIVE",
    autoRenew: true,
    nextRenewalDate: new Date("2026-11-29T20:30:00.000Z"),
    renewalAttempts: 1,
    lastRenewalStatus: "PROCESSING",
    razorpayCustomerId: "customer_test_1",
    razorpayTokenId: "token_test_1"
  };
  const calls = {
    createOrder: 0,
    fetchPayments: 0,
    createRecurringPayment: 0,
    submittedOrderIds: []
  };
  let subscriptionFailureUpdate;
  const db = {
    $transaction: async (callback) => callback(db),
    subscription: {
      findMany: async () => [subscription],
      findUnique: async () => ({
        id: subscription.id,
        status: "ACTIVE",
        renewalAttempts: subscription.renewalAttempts,
        plan: { name: "Starter" }
      }),
      update: async ({ data }) => {
        subscriptionFailureUpdate = data;
        Object.assign(subscription, data);
      }
    },
    customerSubscription: {
      findMany: async () => []
    },
    billingPayment: {
      findFirst: async () => payment,
      updateMany: async ({ where, data }) => {
        const statusMatches =
          typeof where.status === "string"
            ? payment.status === where.status
            : where.status?.in?.includes(payment.status);
        const updatedAtMatches =
          !where.updatedAt || payment.updatedAt <= where.updatedAt.lte;
        if (!statusMatches || !updatedAtMatches) return { count: 0 };
        Object.assign(payment, data, { updatedAt: now });
        return { count: 1 };
      },
      findUnique: async () => payment
    }
  };
  const razorpay = {
    orders: {
      create: async ({ amount, currency, receipt }) => {
        calls.createOrder += 1;
        return {
          id: "order_test_recovered",
          amount,
          currency,
          receipt
        };
      },
      fetchPayments: async (orderId) => {
        calls.fetchPayments += 1;
        assert.ok(orderId);
        return { items: providerPayments };
      },
      fetch: async (orderId) => {
        assert.equal(orderId, payment.razorpayOrderId);
        return { id: orderId, status: providerOrderStatus };
      }
    },
    customers: {
      fetch: async () => ({ email: "billing@example.test", contact: "9876543210" })
    },
    payments: {
      createRecurringPayment: async (request) => {
        calls.createRecurringPayment += 1;
        calls.submittedOrderIds.push(request.order_id);
        return createRecurringPayment(request);
      }
    }
  };

  return {
    calls,
    db,
    payment,
    get subscriptionFailureUpdate() {
      return subscriptionFailureUpdate;
    },
    createOrganizationGateway: () => razorpay
  };
};

test("stale renewal reconciles the existing order before retrying and never creates another order", async () => {
  const context = makeRenewalContext([]);
  const results = await runDueAutoRenewals(now, {
    db: context.db,
    createOrganizationGateway: context.createOrganizationGateway,
    createCustomerGateway: () => {
      throw new Error("No customer subscription should be processed");
    }
  });

  assert.deepEqual(results, [{
    type: "organization",
    subscriptionId: "subscription-1",
    status: "PROCESSING"
  }]);
  assert.equal(context.payment.status, "PROCESSING");
  assert.equal(context.calls.createRecurringPayment, 1);
  assert.deepEqual(context.calls.submittedOrderIds, ["order_test_renewal"]);
  assert.equal(context.calls.fetchPayments, 2);
});

test("a recurring charge response without a payment ID remains PROCESSING for reconciliation", async () => {
  const context = makeRenewalContext([], async () => ({}));
  const results = await runDueAutoRenewals(now, {
    db: context.db,
    createOrganizationGateway: context.createOrganizationGateway,
    createCustomerGateway: () => {
      throw new Error("No customer subscription should be processed");
    }
  });

  assert.equal(results[0].status, "PROCESSING");
  assert.equal(context.payment.status, "PROCESSING");
  assert.equal(context.calls.createRecurringPayment, 1);
  assert.equal(context.subscriptionFailureUpdate, undefined);
});

test("an HTTP client error from the recurring charge is reconciled instead of immediately retried", async () => {
  const context = makeRenewalContext([], async () => {
    throw Object.assign(new Error("payment request rejected"), { statusCode: 422 });
  });
  const results = await runDueAutoRenewals(now, {
    db: context.db,
    createOrganizationGateway: context.createOrganizationGateway,
    createCustomerGateway: () => {
      throw new Error("No customer subscription should be processed");
    }
  });

  assert.equal(results[0].status, "PROCESSING");
  assert.equal(context.payment.status, "PROCESSING");
  assert.equal(context.calls.createRecurringPayment, 1);
  assert.equal(context.subscriptionFailureUpdate, undefined);
});

test("stale renewal with an authorized provider payment is not charged again", async () => {
  const context = makeRenewalContext([{
    id: "pay_test_pending",
    order_id: "order_test_renewal",
    status: "authorized",
    amount: 99900,
    currency: "INR"
  }]);
  const results = await runDueAutoRenewals(now, {
    db: context.db,
    createOrganizationGateway: context.createOrganizationGateway,
    createCustomerGateway: () => {
      throw new Error("No customer subscription should be processed");
    }
  });

  assert.equal(results[0].status, "PROCESSING");
  assert.equal(context.calls.createRecurringPayment, 0);
  assert.equal(context.calls.fetchPayments, 1);
});

test("stale renewal is only failed after Razorpay reports every order payment failed", async () => {
  const context = makeRenewalContext([{
    id: "pay_test_failed",
    order_id: "order_test_renewal",
    status: "failed",
    amount: 99900,
    currency: "INR"
  }]);
  const results = await runDueAutoRenewals(now, {
    db: context.db,
    createOrganizationGateway: context.createOrganizationGateway,
    createCustomerGateway: () => {
      throw new Error("No customer subscription should be processed");
    }
  });

  assert.equal(results[0].status, "FAILED");
  assert.equal(context.calls.createRecurringPayment, 0);
  assert.equal(context.subscriptionFailureUpdate.lastRenewalStatus, "FAILED");
});

test("a paid Razorpay order is not failed when its payment list is temporarily incomplete", async () => {
  const context = makeRenewalContext([{
    id: "pay_test_failed",
    order_id: "order_test_renewal",
    status: "failed",
    amount: 99900,
    currency: "INR"
  }], undefined, "paid");
  const results = await runDueAutoRenewals(now, {
    db: context.db,
    createOrganizationGateway: context.createOrganizationGateway,
    createCustomerGateway: () => {
      throw new Error("No customer subscription should be processed");
    }
  });

  assert.equal(results[0].status, "PROCESSING");
  assert.equal(context.payment.status, "PROCESSING");
  assert.equal(context.calls.createRecurringPayment, 0);
  assert.equal(context.subscriptionFailureUpdate, undefined);
});

test("stale PROCESSING renewal without an order recovers before any recurring request", async () => {
  const context = makeRenewalContext([]);
  context.payment.razorpayOrderId = null;
  const results = await runDueAutoRenewals(now, {
    db: context.db,
    createOrganizationGateway: context.createOrganizationGateway,
    createCustomerGateway: () => {
      throw new Error("No customer subscription should be processed");
    }
  });

  assert.equal(results[0].status, "PROCESSING");
  assert.equal(context.calls.createOrder, 1);
  assert.equal(context.calls.createRecurringPayment, 1);
  assert.equal(context.payment.razorpayOrderId, "order_test_recovered");
});

test("a failed customer webhook is reconciled if the source renewal update was interrupted", async () => {
  const context = makeRenewalContext([{
    id: "pay_test_failed",
    order_id: "order_test_renewal",
    status: "failed",
    amount: 99900,
    currency: "INR"
  }]);
  context.payment.status = "FAILED";
  context.payment.errorCode = "PAYMENT_FAILED";
  const results = await runDueAutoRenewals(now, {
    db: context.db,
    createOrganizationGateway: context.createOrganizationGateway,
    createCustomerGateway: () => {
      throw new Error("No customer subscription should be processed");
    }
  });

  assert.equal(results[0].status, "FAILED");
  assert.equal(context.calls.createRecurringPayment, 0);
  assert.equal(context.subscriptionFailureUpdate.lastRenewalStatus, "FAILED");
});

test("a confirmed provider failure closes a PROCESSING payment and schedules a bounded retry", async () => {
  const payment = {
    id: "billing-payment-renewal",
    status: "PROCESSING",
    renewalSourceSubscriptionId: "subscription-1"
  };
  let paymentUpdate;
  let subscriptionUpdate;
  const db = {
    $transaction: async (callback) => callback({
      billingPayment: {
        findUnique: async () => ({ status: "PROCESSING" }),
        updateMany: async ({ data }) => {
          paymentUpdate = data;
          return { count: 1 };
        }
      },
      subscription: {
        findUnique: async () => ({
          id: "subscription-1",
          status: "ACTIVE",
          renewalAttempts: 1,
          plan: { name: "Starter" }
        }),
        update: async ({ data }) => {
          subscriptionUpdate = data;
        }
      }
    })
  };

  await markRenewalFailed("organization", payment, now, db, "RENEWAL_CHARGE_FAILED");

  assert.deepEqual(paymentUpdate, {
    status: "FAILED",
    errorCode: "RENEWAL_CHARGE_FAILED"
  });
  assert.equal(subscriptionUpdate.lastRenewalStatus, "FAILED");
  assert.equal(subscriptionUpdate.renewalAttempts, 1);
  assert.equal(subscriptionUpdate.nextRenewalDate.toISOString(), "2026-12-02T20:30:00.000Z");
});

test("a delayed failure event cannot move an already-paid renewal back to retry", async () => {
  const payment = {
    id: "billing-payment-renewal",
    status: "PAID",
    renewalSourceSubscriptionId: "subscription-1"
  };
  let subscriptionRead = false;
  const db = {
    $transaction: async (callback) => callback({
      billingPayment: {
        findUnique: async () => ({ status: "PAID" })
      },
      subscription: {
        findUnique: async () => {
          subscriptionRead = true;
          return null;
        }
      }
    })
  };

  const result = await markRenewalFailed("organization", payment, now, db);

  assert.deepEqual(result, { pastDue: false });
  assert.equal(subscriptionRead, false);
});

test("a concurrent capture that wins the failure transition cannot be moved back to retry", async () => {
  const payment = {
    id: "billing-payment-renewal",
    status: "PROCESSING",
    renewalSourceSubscriptionId: "subscription-1"
  };
  let paymentReads = 0;
  let subscriptionRead = false;
  const db = {
    $transaction: async (callback) => callback({
      billingPayment: {
        findUnique: async () => ({
          status: ++paymentReads === 1 ? "PROCESSING" : "PAID"
        }),
        updateMany: async () => ({ count: 0 })
      },
      subscription: {
        findUnique: async () => {
          subscriptionRead = true;
          return null;
        }
      }
    })
  };

  const result = await markRenewalFailed("organization", payment, now, db);

  assert.deepEqual(result, { pastDue: false });
  assert.equal(paymentReads, 2);
  assert.equal(subscriptionRead, false);
});
