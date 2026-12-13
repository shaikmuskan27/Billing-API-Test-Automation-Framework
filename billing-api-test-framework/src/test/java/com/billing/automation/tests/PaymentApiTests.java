package com.billing.automation.tests;

import com.billing.automation.base.BaseTest;
import com.billing.automation.models.BillingPayloads;
import io.restassured.response.Response;
import org.testng.Assert;
import org.testng.annotations.Test;

import java.math.BigDecimal;
import java.sql.SQLException;
import java.util.Map;
import java.util.UUID;

import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.notNullValue;

/**
 * Payment processing, idempotency, overpayment, boundary, and ledger reconciliation tests (9 test cases).
 */
public class PaymentApiTests extends BaseTest {

    private static final String PAY_ACCOUNT = "acc_enterprise_01";

    private String seedOpenInvoice(String amount) {
        return apiClient.createInvoice(
                BillingPayloads.invoice(PAY_ACCOUNT, new BigDecimal(amount), "USD", "Payment Test Invoice")
        ).then().statusCode(201).extract().jsonPath().getString("id");
    }

    @Test(priority = 1, description = "TC-PAY-01: Full payment settles OPEN invoice to PAID and reconciles MySQL ledger")
    public void testFullPaymentSettlesInvoice() throws SQLException {
        String invoiceId = seedOpenInvoice("200.00");
        String idemKey = "idem_" + UUID.randomUUID();

        Response res = apiClient.createPayment(
                BillingPayloads.payment(invoiceId, new BigDecimal("200.00"), "USD", "ACH-9901"), idemKey
        );
        res.then()
                .statusCode(201)
                .body("id", notNullValue())
                .body("status", equalTo("CAPTURED"))
                .body("invoiceStatus", equalTo("PAID"));

        String paymentId = res.jsonPath().getString("id");
        Map<String, Object> payRow = db.findPaymentById(paymentId).orElseThrow();
        Map<String, Object> invRow = db.findInvoiceById(invoiceId).orElseThrow();

        Assert.assertEquals(payRow.get("status"), "CAPTURED");
        Assert.assertEquals(invRow.get("status"), "PAID");
        Assert.assertEquals(((BigDecimal) invRow.get("amount_paid")).compareTo(new BigDecimal("200.00")), 0);
    }

    @Test(priority = 2, description = "TC-PAY-02: Partial payment updates invoice to PARTIALLY_PAID and tracks remaining balance")
    public void testPartialPaymentUpdatesBalance() throws SQLException {
        String invoiceId = seedOpenInvoice("500.00");

        Response res = apiClient.createPayment(
                BillingPayloads.payment(invoiceId, new BigDecimal("175.50"), "USD", "WIRE-441"), "idem_" + UUID.randomUUID()
        );
        res.then()
                .statusCode(201)
                .body("invoiceStatus", equalTo("PARTIALLY_PAID"));

        Map<String, Object> invRow = db.findInvoiceById(invoiceId).orElseThrow();
        Assert.assertEquals(invRow.get("status"), "PARTIALLY_PAID");
        Assert.assertEquals(((BigDecimal) invRow.get("amount_paid")).compareTo(new BigDecimal("175.50")), 0);
        Assert.assertEquals(db.sumCapturedPaymentsForInvoice(invoiceId).compareTo(new BigDecimal("175.50")), 0);
    }

    @Test(priority = 3, description = "TC-PAY-03: Duplicate payment request with identical Idempotency-Key replays safely without double-charge")
    public void testDuplicatePaymentWithSameIdempotencyKey() throws SQLException {
        String invoiceId = seedOpenInvoice("150.00");
        String sharedKey = "idem_replay_" + UUID.randomUUID();
        Map<String, Object> payload = BillingPayloads.payment(invoiceId, new BigDecimal("150.00"), "USD", "CARD-7712");

        Response first = apiClient.createPayment(payload, sharedKey);
        first.then().statusCode(201);
        String firstPaymentId = first.jsonPath().getString("id");

        Response duplicate = apiClient.createPayment(payload, sharedKey);
        duplicate.then()
                .statusCode(200)
                .body("id", equalTo(firstPaymentId))
                .body("idempotentReplay", equalTo(true));

        Assert.assertEquals(db.countPaymentsForInvoice(invoiceId), 1,
                "Idempotent replay must never create a second payment row in MySQL");
        Assert.assertEquals(db.sumCapturedPaymentsForInvoice(invoiceId).compareTo(new BigDecimal("150.00")), 0);
    }

    @Test(priority = 4, description = "TC-PAY-04: Duplicate payment with new Idempotency-Key against an already PAID invoice returns 409 Conflict")
    public void testDuplicatePaymentOnAlreadyPaidInvoiceReturns409() throws SQLException {
        String invoiceId = seedOpenInvoice("80.00");

        apiClient.createPayment(
                BillingPayloads.payment(invoiceId, new BigDecimal("80.00"), "USD", "CARD-1001"), "idem_" + UUID.randomUUID()
        ).then().statusCode(201);

        Response secondAttempt = apiClient.createPayment(
                BillingPayloads.payment(invoiceId, new BigDecimal("80.00"), "USD", "CARD-1002"), "idem_" + UUID.randomUUID()
        );
        secondAttempt.then().statusCode(409).body("error", equalTo("INVOICE_ALREADY_PAID"));

        Assert.assertEquals(db.countPaymentsForInvoice(invoiceId), 1);
    }

    @Test(priority = 5, description = "TC-PAY-05: Reject overpayment exceeding remaining invoice balance")
    public void testRejectOverpaymentBeyondInvoiceBalance() throws SQLException {
        String invoiceId = seedOpenInvoice("100.00");

        Response res = apiClient.createPayment(
                BillingPayloads.payment(invoiceId, new BigDecimal("100.01"), "USD", "OVERPAY-01"), "idem_" + UUID.randomUUID()
        );
        res.then().statusCode(422).body("error", equalTo("OVERPAYMENT_NOT_ALLOWED"));

        Assert.assertEquals(db.countPaymentsForInvoice(invoiceId), 0);
        Assert.assertEquals(db.findInvoiceById(invoiceId).orElseThrow().get("status"), "OPEN");
    }

    @Test(priority = 6, description = "TC-PAY-06: Reject zero and negative payment amounts with 400 Bad Request")
    public void testRejectZeroAndNegativePaymentAmounts() throws SQLException {
        String invoiceId = seedOpenInvoice("90.00");

        apiClient.createPayment(
                BillingPayloads.payment(invoiceId, BigDecimal.ZERO, "USD", "ZERO-PAY"), "idem_" + UUID.randomUUID()
        ).then().statusCode(400).body("error", equalTo("VALIDATION_ERROR"));

        apiClient.createPayment(
                BillingPayloads.payment(invoiceId, new BigDecimal("-25.00"), "USD", "NEG-PAY"), "idem_" + UUID.randomUUID()
        ).then().statusCode(400).body("error", equalTo("VALIDATION_ERROR"));

        Assert.assertEquals(db.countPaymentsForInvoice(invoiceId), 0);
    }

    @Test(priority = 7, description = "TC-PAY-07: Boundary test - exact penny payment (0.01) settles 0.01 invoice accurately")
    public void testMinimumCentBoundaryPayment() throws SQLException {
        String invoiceId = seedOpenInvoice("0.01");

        Response res = apiClient.createPayment(
                BillingPayloads.payment(invoiceId, new BigDecimal("0.01"), "USD", "CENT-01"), "idem_" + UUID.randomUUID()
        );
        res.then().statusCode(201).body("invoiceStatus", equalTo("PAID"));

        Assert.assertEquals(db.sumCapturedPaymentsForInvoice(invoiceId).compareTo(new BigDecimal("0.01")), 0);
    }

    @Test(priority = 8, description = "TC-PAY-08: Reject payment whose currency mismatches invoice currency")
    public void testRejectCurrencyMismatchPayment() throws SQLException {
        String invoiceId = seedOpenInvoice("60.00");

        Response res = apiClient.createPayment(
                BillingPayloads.payment(invoiceId, new BigDecimal("60.00"), "EUR", "FX-ERR"), "idem_" + UUID.randomUUID()
        );
        res.then().statusCode(422).body("error", equalTo("CURRENCY_MISMATCH"));

        Assert.assertEquals(db.countPaymentsForInvoice(invoiceId), 0);
    }

    @Test(priority = 9, description = "TC-PAY-09: Refund captured payment and verify MySQL payment & invoice state reversal")
    public void testRefundCapturedPaymentReconcilesMySql() throws SQLException {
        String invoiceId = seedOpenInvoice("140.00");
        String paymentId = apiClient.createPayment(
                BillingPayloads.payment(invoiceId, new BigDecimal("140.00"), "USD", "REF-ORIG"), "idem_" + UUID.randomUUID()
        ).then().statusCode(201).extract().jsonPath().getString("id");

        Response refund = apiClient.refundPayment(paymentId, Map.of("reason", "Customer duplicate billing request"));
        refund.then()
                .statusCode(200)
                .body("status", equalTo("REFUNDED"));

        Map<String, Object> payRow = db.findPaymentById(paymentId).orElseThrow();
        Map<String, Object> invRow = db.findInvoiceById(invoiceId).orElseThrow();
        Assert.assertEquals(payRow.get("status"), "REFUNDED");
        Assert.assertEquals(invRow.get("status"), "REFUNDED");
        Assert.assertEquals(((BigDecimal) invRow.get("amount_paid")).compareTo(BigDecimal.ZERO), 0);
    }
}
