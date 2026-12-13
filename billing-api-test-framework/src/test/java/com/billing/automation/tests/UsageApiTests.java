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
 * Metered usage ingestion, aggregation, and invoice-generation integration tests (8 test cases).
 */
public class UsageApiTests extends BaseTest {

    private static final String USAGE_ACCOUNT = "acc_growth_02";

    @Test(priority = 1, description = "TC-USG-01: Record valid metered usage event and verify MySQL persistence")
    public void testRecordValidUsageAndVerifyDb() throws SQLException {
        String eventId = "evt_" + UUID.randomUUID();
        Map<String, Object> payload = BillingPayloads.usage(
                USAGE_ACCOUNT, "api_requests", 1500, new BigDecimal("0.02"), "2026-12", eventId
        );

        Response response = apiClient.recordUsage(payload);
        response.then()
                .statusCode(201)
                .body("id", notNullValue())
                .body("quantity", equalTo(1500))
                .body("totalCost", equalTo(30.00f));

        String usageId = response.jsonPath().getString("id");
        Map<String, Object> dbRow = db.findUsageById(usageId).orElseThrow();
        Assert.assertEquals(dbRow.get("quantity"), 1500L);
        Assert.assertEquals(dbRow.get("event_id"), eventId);
    }

    @Test(priority = 2, description = "TC-USG-02: Aggregate metered usage across multiple events for a billing period")
    public void testAggregateUsageByAccountAndPeriod() {
        String period = "2026-11";
        apiClient.recordUsage(BillingPayloads.usage(
                USAGE_ACCOUNT, "storage_gb", 200, new BigDecimal("0.10"), period, "evt_" + UUID.randomUUID()
        )).then().statusCode(201);

        apiClient.recordUsage(BillingPayloads.usage(
                USAGE_ACCOUNT, "storage_gb", 300, new BigDecimal("0.10"), period, "evt_" + UUID.randomUUID()
        )).then().statusCode(201);

        Response summary = apiClient.aggregateUsage(USAGE_ACCOUNT, period);
        summary.then()
                .statusCode(200)
                .body("accountId", equalTo(USAGE_ACCOUNT))
                .body("billingPeriod", equalTo(period))
                .body("totalUnits", equalTo(500))
                .body("totalAmount", equalTo(50.00f));
    }

    @Test(priority = 3, description = "TC-USG-03: End-to-end integration - generate invoice from accumulated usage and verify JDBC ledger")
    public void testGenerateInvoiceFromAccumulatedUsage() throws SQLException {
        String period = "2026-10";
        apiClient.recordUsage(BillingPayloads.usage(
                USAGE_ACCOUNT, "compute_hours", 40, new BigDecimal("2.50"), period, "evt_" + UUID.randomUUID()
        )).then().statusCode(201);

        Response invoiceRes = apiClient.generateInvoiceFromUsage(USAGE_ACCOUNT, period);
        invoiceRes.then()
                .statusCode(201)
                .body("accountId", equalTo(USAGE_ACCOUNT))
                .body("status", equalTo("OPEN"));

        String invoiceId = invoiceRes.jsonPath().getString("id");
        Map<String, Object> dbRow = db.findInvoiceById(invoiceId).orElseThrow();
        Assert.assertEquals(((BigDecimal) dbRow.get("amount_due")).compareTo(new BigDecimal("100.00")), 0,
                "Generated MySQL invoice amount must match summed usage charges");
    }

    @Test(priority = 4, description = "TC-USG-04: Deduplicate repeated usage eventId and prevent double-counting in MySQL")
    public void testDuplicateUsageEventIdRejected() throws SQLException {
        String duplicateEventId = "evt_dup_" + UUID.randomUUID();
        Map<String, Object> payload = BillingPayloads.usage(
                USAGE_ACCOUNT, "api_requests", 500, new BigDecimal("0.01"), "2026-12", duplicateEventId
        );

        apiClient.recordUsage(payload).then().statusCode(201);
        apiClient.recordUsage(payload).then().statusCode(409).body("error", equalTo("DUPLICATE_EVENT"));

        Assert.assertEquals(db.countUsageByEventId(duplicateEventId), 1,
                "MySQL must contain strictly one usage row per unique event_id");
    }

    @Test(priority = 5, description = "TC-USG-05: Reject zero usage quantity with 400 Bad Request")
    public void testRejectZeroUsageQuantity() throws SQLException {
        String eventId = "evt_zero_" + UUID.randomUUID();
        Response response = apiClient.recordUsage(BillingPayloads.usage(
                USAGE_ACCOUNT, "api_requests", 0, new BigDecimal("0.05"), "2026-12", eventId
        ));
        response.then().statusCode(400).body("error", equalTo("VALIDATION_ERROR"));
        Assert.assertEquals(db.countUsageByEventId(eventId), 0);
    }

    @Test(priority = 6, description = "TC-USG-06: Reject negative usage quantity and negative unit price")
    public void testRejectNegativeUsageValues() throws SQLException {
        String eventId = "evt_neg_" + UUID.randomUUID();
        Response response = apiClient.recordUsage(BillingPayloads.usage(
                USAGE_ACCOUNT, "compute_hours", -15, new BigDecimal("-1.00"), "2026-12", eventId
        ));
        response.then().statusCode(400).body("error", equalTo("VALIDATION_ERROR"));
        Assert.assertEquals(db.countUsageByEventId(eventId), 0);
    }

    @Test(priority = 7, description = "TC-USG-07: Boundary test - reject usage quantity exceeding single-event ceiling (10,000,000)")
    public void testRejectExcessiveBoundaryUsageQuantity() throws SQLException {
        String eventId = "evt_max_" + UUID.randomUUID();
        Response response = apiClient.recordUsage(BillingPayloads.usage(
                USAGE_ACCOUNT, "api_requests", 10_000_001L, new BigDecimal("0.001"), "2026-12", eventId
        ));
        response.then().statusCode(400).body("error", equalTo("VALIDATION_ERROR"));
        Assert.assertEquals(db.countUsageByEventId(eventId), 0);
    }

    @Test(priority = 8, description = "TC-USG-08: Reject invalid billingPeriod format (non YYYY-MM) with 400 Bad Request")
    public void testRejectInvalidBillingPeriodFormat() {
        Response response = apiClient.recordUsage(BillingPayloads.usage(
                USAGE_ACCOUNT, "storage_gb", 50, new BigDecimal("0.10"), "2026-13-99", "evt_" + UUID.randomUUID()
        ));
        response.then().statusCode(400).body("error", equalTo("VALIDATION_ERROR"));
    }
}
