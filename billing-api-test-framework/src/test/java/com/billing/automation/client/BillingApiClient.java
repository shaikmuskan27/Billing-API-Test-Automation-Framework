package com.billing.automation.client;

import com.billing.automation.config.ConfigManager;
import io.restassured.builder.RequestSpecBuilder;
import io.restassured.http.ContentType;
import io.restassured.response.Response;
import io.restassured.specification.RequestSpecification;

import java.util.Map;

import static io.restassured.RestAssured.given;

/**
 * Reusable REST Assured HTTP client wrapper for the Billing API.
 */
public class BillingApiClient {

    private final RequestSpecification baseSpec;

    public BillingApiClient() {
        this.baseSpec = new RequestSpecBuilder()
                .setBaseUri(ConfigManager.getApiBaseUrl())
                .setContentType(ContentType.JSON)
                .setAccept(ContentType.JSON)
                .build();
    }

    public RequestSpecification authorizedSpec(String token) {
        return given()
                .spec(baseSpec)
                .header("Authorization", "Bearer " + token);
    }

    public RequestSpecification adminSpec() {
        return authorizedSpec(ConfigManager.getAdminToken());
    }

    public RequestSpecification anonymousSpec() {
        return given().spec(baseSpec);
    }

    // --- Invoices ---
    public Response createInvoice(Object payload) {
        return adminSpec().body(payload).when().post("/invoices");
    }

    public Response getInvoice(String invoiceId) {
        return adminSpec().when().get("/invoices/{id}", invoiceId);
    }

    public Response listInvoices(Map<String, String> queryParams) {
        RequestSpecification spec = adminSpec();
        if (queryParams != null && !queryParams.isEmpty()) {
            spec.queryParams(queryParams);
        }
        return spec.when().get("/invoices");
    }

    public Response updateInvoiceStatus(String invoiceId, String status) {
        return adminSpec()
                .body(Map.of("status", status))
                .when()
                .patch("/invoices/{id}/status", invoiceId);
    }

    public Response voidInvoice(String invoiceId) {
        return adminSpec().when().post("/invoices/{id}/void", invoiceId);
    }

    // --- Usage ---
    public Response recordUsage(Object payload) {
        return adminSpec().body(payload).when().post("/usage");
    }

    public Response aggregateUsage(String accountId, String billingPeriod) {
        return adminSpec()
                .queryParam("accountId", accountId)
                .queryParam("billingPeriod", billingPeriod)
                .when()
                .get("/usage/summary");
    }

    public Response generateInvoiceFromUsage(String accountId, String billingPeriod) {
        return adminSpec()
                .body(Map.of("accountId", accountId, "billingPeriod", billingPeriod))
                .when()
                .post("/invoices/from-usage");
    }

    // --- Payments ---
    public Response createPayment(Object payload, String idempotencyKey) {
        RequestSpecification spec = adminSpec().body(payload);
        if (idempotencyKey != null) {
            spec.header("Idempotency-Key", idempotencyKey);
        }
        return spec.when().post("/payments");
    }

    public Response refundPayment(String paymentId, Object payload) {
        return adminSpec().body(payload).when().post("/payments/{id}/refund", paymentId);
    }

    // --- Raw / Negative helpers ---
    public Response postRawJson(String path, String rawBody, String token) {
        RequestSpecification spec = (token == null) ? anonymousSpec() : authorizedSpec(token);
        return spec.body(rawBody).when().post(path);
    }
}
