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
import java.util.UUID;

import static org.hamcrest.Matchers.equalTo;

/**
 * Security, authentication, authorization, and SQL injection resilience tests (8 test cases).
 */
public class SecurityAndAuthTests extends BaseTest {

    @Test(priority = 1, description = "TC-SEC-01: Reject request with missing Authorization header (401 Unauthorized)")
    public void testMissingAuthHeaderReturns401() {
        Response res = apiClient.anonymousSpec().when().get("/invoices");
        res.then()
                .statusCode(401)
                .body("error", equalTo("UNAUTHORIZED"));
    }

    @Test(priority = 2, description = "TC-SEC-02: Reject expired Bearer token with 401 TOKEN_EXPIRED")
    public void testExpiredAuthTokenReturns401() {
        Response res = apiClient.authorizedSpec(ConfigManager.getExpiredToken())
                .when()
                .get("/invoices");
        res.then()
                .statusCode(401)
                .body("error", equalTo("TOKEN_EXPIRED"));
    }

    @Test(priority = 3, description = "TC-SEC-03: Reject malformed or tampered Bearer token with 401 Unauthorized")
    public void testTamperedAuthTokenReturns401() {
        Response res = apiClient.authorizedSpec("tampered.jwt.signature_invalid")
                .when()
                .get("/invoices");
        res.then()
                .statusCode(401)
                .body("error", equalTo("INVALID_TOKEN"));
    }

    @Test(priority = 4, description = "TC-SEC-04: Reject write mutation from read-only token with 403 Forbidden")
    public void testReadOnlyTokenCannotCreateInvoice() throws SQLException {
        int countBefore = db.countInvoices();

        Response res = apiClient.authorizedSpec(ConfigManager.getReadonlyToken())
                .body(BillingPayloads.invoice("acc_enterprise_01", new BigDecimal("50.00"), "USD", "Unauthorized Write"))
                .when()
                .post("/invoices");
        res.then()
                .statusCode(403)
                .body("error", equalTo("FORBIDDEN"));

        Assert.assertEquals(db.countInvoices(), countBefore, "403 Forbidden request must never modify MySQL");
    }

    @Test(priority = 5, description = "TC-SEC-05: Neutralize SQL injection tautology in invoice list filter (?accountId=' OR '1'='1)")
    public void testSqlInjectionInQueryFilterBlocked() {
        Response res = apiClient.listInvoices(Map.of("accountId", "' OR '1'='1"));
        res.then()
                .statusCode(400)
                .body("error", equalTo("INVALID_INPUT"));
    }

    @Test(priority = 6, description = "TC-SEC-06: Neutralize stacked SQL injection in path parameter and verify invoices table survives in MySQL")
    public void testSqlInjectionInPathParameterBlocked() throws SQLException {
        Response res = apiClient.getInvoice("inv_1; DROP TABLE invoices;--");
        res.then()
                .statusCode(400)
                .body("error", equalTo("INVALID_INPUT"));

        Assert.assertTrue(db.tableExists("invoices"),
                "MySQL invoices table must remain intact after SQL injection attempt");
    }

    @Test(priority = 7, description = "TC-SEC-07: Neutralize SQL injection payload inside payment reference field via parameterized query")
    public void testSqlInjectionInPaymentReferenceSafelyRejectedOrParameterized() throws SQLException {
        String invoiceId = apiClient.createInvoice(
                BillingPayloads.invoice("acc_enterprise_01", new BigDecimal("45.00"), "USD", "SQLi Target")
        ).jsonPath().getString("id");

        Response res = apiClient.createPayment(
                BillingPayloads.payment(invoiceId, new BigDecimal("45.00"), "USD", "'; UPDATE invoices SET amount_due=0;--"),
                "idem_" + UUID.randomUUID()
        );
        res.then()
                .statusCode(400)
                .body("error", equalTo("INVALID_INPUT"));

        Map<String, Object> invRow = db.findInvoiceById(invoiceId).orElseThrow();
        Assert.assertEquals(((BigDecimal) invRow.get("amount_due")).compareTo(new BigDecimal("45.00")), 0,
                "Invoice amount_due in MySQL must remain unmodified");
    }

    @Test(priority = 8, description = "TC-SEC-08: Reject invalid content-type and script/XSS malformed invoice description")
    public void testRejectMalformedPayloadAndXssInjection() throws SQLException {
        int countBefore = db.countInvoices();

        Response res = apiClient.createInvoice(
                BillingPayloads.invoice("acc_enterprise_01", new BigDecimal("75.00"), "USD", "<script>alert('xss')</script>")
        );
        res.then()
                .statusCode(400)
                .body("error", equalTo("VALIDATION_ERROR"));

        Assert.assertEquals(db.countInvoices(), countBefore);
    }
}
