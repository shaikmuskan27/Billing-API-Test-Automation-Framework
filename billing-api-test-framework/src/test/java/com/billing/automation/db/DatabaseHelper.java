package com.billing.automation.db;

import com.billing.automation.config.ConfigManager;

import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

/**
 * JDBC verification helper used after REST Assured API calls to assert exact
 * persisted MySQL state across accounts, invoices, usage_records, and payments.
 */
public class DatabaseHelper implements AutoCloseable {

    private Connection connection;

    public Connection getConnection() throws SQLException {
        if (connection == null || connection.isClosed()) {
            connection = DriverManager.getConnection(
                    ConfigManager.getDbUrl(),
                    ConfigManager.getDbUsername(),
                    ConfigManager.getDbPassword()
            );
        }
        return connection;
    }

    public boolean isHealthy() {
        String sql = "SELECT 1";
        try (PreparedStatement stmt = getConnection().prepareStatement(sql);
             ResultSet rs = stmt.executeQuery()) {
            return rs.next() && rs.getInt(1) == 1;
        } catch (SQLException e) {
            return false;
        }
    }

    public Optional<Map<String, Object>> findInvoiceById(String invoiceId) throws SQLException {
        String sql = "SELECT id, account_id, amount_due, amount_paid, currency, status, description " +
                     "FROM invoices WHERE id = ?";
        try (PreparedStatement stmt = getConnection().prepareStatement(sql)) {
            stmt.setString(1, invoiceId);
            try (ResultSet rs = stmt.executeQuery()) {
                if (!rs.next()) {
                    return Optional.empty();
                }
                Map<String, Object> row = new HashMap<>();
                row.put("id", rs.getString("id"));
                row.put("account_id", rs.getString("account_id"));
                row.put("amount_due", rs.getBigDecimal("amount_due"));
                row.put("amount_paid", rs.getBigDecimal("amount_paid"));
                row.put("currency", rs.getString("currency"));
                row.put("status", rs.getString("status"));
                row.put("description", rs.getString("description"));
                return Optional.of(row);
            }
        }
    }

    public int countInvoices() throws SQLException {
        String sql = "SELECT COUNT(*) FROM invoices";
        try (PreparedStatement stmt = getConnection().prepareStatement(sql);
             ResultSet rs = stmt.executeQuery()) {
            rs.next();
            return rs.getInt(1);
        }
    }

    public Optional<Map<String, Object>> findUsageById(String usageId) throws SQLException {
        String sql = "SELECT id, account_id, metric_name, quantity, unit_price, billing_period, event_id " +
                     "FROM usage_records WHERE id = ?";
        try (PreparedStatement stmt = getConnection().prepareStatement(sql)) {
            stmt.setString(1, usageId);
            try (ResultSet rs = stmt.executeQuery()) {
                if (!rs.next()) {
                    return Optional.empty();
                }
                Map<String, Object> row = new HashMap<>();
                row.put("id", rs.getString("id"));
                row.put("account_id", rs.getString("account_id"));
                row.put("metric_name", rs.getString("metric_name"));
                row.put("quantity", rs.getLong("quantity"));
                row.put("unit_price", rs.getBigDecimal("unit_price"));
                row.put("billing_period", rs.getString("billing_period"));
                row.put("event_id", rs.getString("event_id"));
                return Optional.of(row);
            }
        }
    }

    public int countUsageByEventId(String eventId) throws SQLException {
        String sql = "SELECT COUNT(*) FROM usage_records WHERE event_id = ?";
        try (PreparedStatement stmt = getConnection().prepareStatement(sql)) {
            stmt.setString(1, eventId);
            try (ResultSet rs = stmt.executeQuery()) {
                rs.next();
                return rs.getInt(1);
            }
        }
    }

    public Optional<Map<String, Object>> findPaymentById(String paymentId) throws SQLException {
        String sql = "SELECT id, invoice_id, amount, currency, status, idempotency_key, reference " +
                     "FROM payments WHERE id = ?";
        try (PreparedStatement stmt = getConnection().prepareStatement(sql)) {
            stmt.setString(1, paymentId);
            try (ResultSet rs = stmt.executeQuery()) {
                if (!rs.next()) {
                    return Optional.empty();
                }
                Map<String, Object> row = new HashMap<>();
                row.put("id", rs.getString("id"));
                row.put("invoice_id", rs.getString("invoice_id"));
                row.put("amount", rs.getBigDecimal("amount"));
                row.put("currency", rs.getString("currency"));
                row.put("status", rs.getString("status"));
                row.put("idempotency_key", rs.getString("idempotency_key"));
                row.put("reference", rs.getString("reference"));
                return Optional.of(row);
            }
        }
    }

    public int countPaymentsForInvoice(String invoiceId) throws SQLException {
        String sql = "SELECT COUNT(*) FROM payments WHERE invoice_id = ? AND status = 'CAPTURED'";
        try (PreparedStatement stmt = getConnection().prepareStatement(sql)) {
            stmt.setString(1, invoiceId);
            try (ResultSet rs = stmt.executeQuery()) {
                rs.next();
                return rs.getInt(1);
            }
        }
    }

    public BigDecimal sumCapturedPaymentsForInvoice(String invoiceId) throws SQLException {
        String sql = "SELECT COALESCE(SUM(amount), 0.00) FROM payments WHERE invoice_id = ? AND status = 'CAPTURED'";
        try (PreparedStatement stmt = getConnection().prepareStatement(sql)) {
            stmt.setString(1, invoiceId);
            try (ResultSet rs = stmt.executeQuery()) {
                rs.next();
                return rs.getBigDecimal(1);
            }
        }
    }

    public boolean tableExists(String tableName) throws SQLException {
        String sql = "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?";
        try (PreparedStatement stmt = getConnection().prepareStatement(sql)) {
            stmt.setString(1, tableName);
            try (ResultSet rs = stmt.executeQuery()) {
                rs.next();
                return rs.getInt(1) == 1;
            }
        }
    }

    @Override
    public void close() throws SQLException {
        if (connection != null && !connection.isClosed()) {
            connection.close();
        }
    }
}
