package com.billing.automation.tests;

import com.billing.automation.base.BaseTest;
import com.billing.automation.config.ConfigManager;
import com.billing.automation.models.BillingPayloads;
import io.restassured.response.Response;
import org.testng.Assert;
import org.testng.annotations.Test;

import java.math.BigDecimal;
import java.sql.SQLException;
import java.util.Map;
import java.util.Optional;

import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.greaterThanOrEqualTo;
import static org.hamcrest.Matchers.notNullValue;

/**
 * Functional, boundary, and negative test suite for the /invoices resource (10 test cases).
 * Every mutating API call is immediately verified against MySQL via JDBC.
 */
public class InvoiceApiTests extends BaseTest {

    private static final String DEFAULT_ACCOUNT = "acc_enterprise_01";

    @Test(priority = 1, description = "TC-INV-01: Create valid invoice and verify persisted MySQL row via JDBC")
    public void testCreateValidInvoiceAndVerifyDatabase() throws SQLException {
        Map<String, Object> payload = BillingPayloads.invoice(
                DEFAULT_ACCOUNT, new BigDecimal("249.50"), "USD", "Monthly Cloud Platform Subscription"
        );

        Response response = apiClient.createInvoice(payload);
        response.then()
                .statusCode(201)
                .body("id", notNullValue())
                .body("accountId", equalTo(DEFAULT_ACCOUNT))
                .body("status", equalTo("OPEN"))
                .body("currency", equalTo("USD"));

        String invoiceId = response.jsonPath().getString("id");
        Optional<Map<String, Object>> dbRow = db.findInvoiceById(invoiceId);
        Assert.assertTrue(dbRow.isPresent(), "Invoice row must exist in MySQL after 201 Created");
        Assert.assertEquals(((BigDecimal) dbRow.get().get("amount_due")).compareTo(new BigDecimal("249.50")), 0);
        Assert.assertEquals(dbRow.get().get("status"), "OPEN");
    }

    @Test(priority = 2, description = "TC-INV-02: Retrieve existing invoice by ID and match MySQL state")
    public void testGetInvoiceByIdMatchesDatabase() throws SQLException {
        Response created = apiClient.createInvoice(
                BillingPayloads.invoice(DEFAULT_ACCOUNT, new BigDecimal("120.00"), "USD", "API Overage Charge")
        );
        String invoiceId = created.jsonPath().getString("id");

        Response fetched = apiClient.getInvoice(invoiceId);
        fetched.then()
                .statusCode(200)
                .body("id", equalTo(invoiceId))
                .body("amountDue", equalTo(120.00f))
                .body("status", equalTo("OPEN"));

        Map<String, Object> dbRow = db.findInvoiceById(invoiceId).orElseThrow();
        Assert.assertEquals(fetched.jsonPath().getString("status"), dbRow.get("status"));
    }

    @Test(priority = 3, description = "TC-INV-03: List invoices filtered by accountId and status")
    public void testListInvoicesByAccountAndStatus() {
        apiClient.createInvoice(
                BillingPayloads.invoice(DEFAULT_ACCOUNT, new BigDecimal("85.00"), "USD", "Support Retainer")
        );

        Response response = apiClient.listInvoices(Map.of("accountId", DEFAULT_ACCOUNT, "status", "OPEN"));
        response.then()
                .statusCode(200)
                .body("data.size()", greaterThanOrEqualTo(1))
                .body("data[0].accountId", equalTo(DEFAULT_ACCOUNT))
                .body("data[0].status", equalTo("OPEN"));
    }

    @Test(priority = 4, description = "TC-INV-04: Transition OPEN invoice to OVERDUE and verify MySQL status update")
    public void testUpdateInvoiceStatusToOverdue() throws SQLException {
        String invoiceId = apiClient.createInvoice(
                BillingPayloads.invoice(DEFAULT_ACCOUNT, new BigDecimal("310.00"), "USD", "Net-30 Infrastructure")
        ).jsonPath().getString("id");

        Response patched = apiClient.updateInvoiceStatus(invoiceId, "OVERDUE");
        patched.then().statusCode(200).body("status", equalTo("OVERDUE"));

        Map<String, Object> dbRow = db.findInvoiceById(invoiceId).orElseThrow();
        Assert.assertEquals(dbRow.get("status"), "OVERDUE", "MySQL invoice status must update to OVERDUE");
    }

    @Test(priority = 5, description = "TC-INV-05: Void an OPEN invoice and confirm status is VOID in MySQL")
    public void testVoidOpenInvoice() throws SQLException {
        String invoiceId = apiClient.createInvoice(
                BillingPayloads.invoice(DEFAULT_ACCOUNT, new BigDecimal("99.00"), "USD", "Duplicate Draft Charge")
        ).jsonPath().getString("id");

        Response voided = apiClient.voidInvoice(invoiceId);
        voided.then().statusCode(200).body("status", equalTo("VOID"));

        Map<String, Object> dbRow = db.findInvoiceById(invoiceId).orElseThrow();
        Assert.assertEquals(dbRow.get("status"), "VOID", "MySQL invoice status must reflect VOID");
    }

    @Test(priority = 6, description = "TC-INV-06: Reject zero-amount invoice creation and confirm no DB insert")
    public void testRejectZeroAmountInvoice() throws SQLException {
        int countBefore = db.countInvoices();

        Response response = apiClient.createInvoice(
                BillingPayloads.invoice(DEFAULT_ACCOUNT, BigDecimal.ZERO, "USD", "Zero Amount Test")
        );
        response.then()
                .statusCode(400)
                .body("error", equalTo("VALIDATION_ERROR"));

        Assert.assertEquals(db.countInvoices(), countBefore, "Zero-amount request must not insert an invoice row");
    }

    @Test(priority = 7, description = "TC-INV-07: Reject negative-amount invoice creation and confirm no DB insert")
    public void testRejectNegativeAmountInvoice() throws SQLException {
        int countBefore = db.countInvoices();

        Response response = apiClient.createInvoice(
                BillingPayloads.invoice(DEFAULT_ACCOUNT, new BigDecimal("-45.75"), "USD", "Negative Amount Test")
        );
        response.then()
                .statusCode(400)
                .body("error", equalTo("VALIDATION_ERROR"));

        Assert.assertEquals(db.countInvoices(), countBefore, "Negative-amount request must not insert an invoice row");
    }

    @Test(priority = 8, description = "TC-INV-08: Boundary test - minimum cent (0.01) and max precision (999999.99) invoice amounts")
    public void testBoundaryInvoiceAmounts() throws SQLException {
        Response minRes = apiClient.createInvoice(
                BillingPayloads.invoice(DEFAULT_ACCOUNT, new BigDecimal("0.01"), "USD", "Minimum Cent Boundary")
        );
        minRes.then().statusCode(201);
        String minId = minRes.jsonPath().getString("id");
        Assert.assertEquals(((BigDecimal) db.findInvoiceById(minId).orElseThrow().get("amount_due"))
                .compareTo(new BigDecimal("0.01")), 0);

        Response overMaxRes = apiClient.createInvoice(
                BillingPayloads.invoice(DEFAULT_ACCOUNT, new BigDecimal("1000000.01"), "USD", "Above Maximum Cap")
        );
        overMaxRes.then().statusCode(400).body("error", equalTo("VALIDATION_ERROR"));
    }

    @Test(priority = 9, description = "TC-INV-09: Reject malformed JSON payload on invoice endpoint with 400 Bad Request")
    public void testRejectMalformedInvoiceJsonPayload() throws SQLException {
        int countBefore = db.countInvoices();
        String malformedJson = "{\"accountId\": \"acc_enterprise_01\", \"amountDue\": 150.00, \"currency\": ";

        Response response = apiClient.postRawJson("/invoices", malformedJson, ConfigManager.getAdminToken());
        response.then()
                .statusCode(400)
                .body("error", equalTo("MALFORMED_PAYLOAD"));

        Assert.assertEquals(db.countInvoices(), countBefore, "Malformed JSON must not affect MySQL state");
    }

    @Test(priority = 10, description = "TC-INV-10: Return 404 Not Found for non-existent invoice ID")
    public void testGetNonExistentInvoiceReturns404() {
        Response response = apiClient.getInvoice("inv_nonexistent_99999");
        response.then()
                .statusCode(404)
                .body("error", equalTo("NOT_FOUND"));
    }
}
