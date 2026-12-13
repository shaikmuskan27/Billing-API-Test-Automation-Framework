package com.billing.automation.models;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Factory builders for Billing API JSON request payloads.
 */
public final class BillingPayloads {

    private BillingPayloads() {
    }

    public static Map<String, Object> invoice(String accountId, BigDecimal amountDue, String currency, String description) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", accountId);
        body.put("amountDue", amountDue);
        body.put("currency", currency);
        body.put("description", description);
        return body;
    }

    public static Map<String, Object> usage(String accountId, String metricName, long quantity,
                                            BigDecimal unitPrice, String billingPeriod, String eventId) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", accountId);
        body.put("metricName", metricName);
        body.put("quantity", quantity);
        body.put("unitPrice", unitPrice);
        body.put("billingPeriod", billingPeriod);
        body.put("eventId", eventId);
        return body;
    }

    public static Map<String, Object> payment(String invoiceId, BigDecimal amount, String currency, String reference) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("invoiceId", invoiceId);
        body.put("amount", amount);
        body.put("currency", currency);
        body.put("reference", reference);
        return body;
    }
}
