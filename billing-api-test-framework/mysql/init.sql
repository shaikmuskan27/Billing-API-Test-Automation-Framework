-- Billing API MySQL 8.0 Schema & Seed Data
CREATE DATABASE IF NOT EXISTS billing_db;
USE billing_db;

CREATE TABLE IF NOT EXISTS accounts (
    id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(160) NOT NULL UNIQUE,
    plan_tier ENUM('STARTER', 'GROWTH', 'ENTERPRISE') NOT NULL DEFAULT 'GROWTH',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS invoices (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    amount_due DECIMAL(12, 2) NOT NULL,
    amount_paid DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    currency CHAR(3) NOT NULL DEFAULT 'USD',
    status ENUM('OPEN', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'VOID', 'REFUNDED') NOT NULL DEFAULT 'OPEN',
    description VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_invoices_account FOREIGN KEY (account_id) REFERENCES accounts(id),
    CONSTRAINT chk_invoice_amount_positive CHECK (amount_due > 0)
);

CREATE TABLE IF NOT EXISTS usage_records (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    metric_name VARCHAR(80) NOT NULL,
    quantity BIGINT NOT NULL,
    unit_price DECIMAL(10, 4) NOT NULL,
    billing_period CHAR(7) NOT NULL,
    event_id VARCHAR(128) NOT NULL UNIQUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_usage_account FOREIGN KEY (account_id) REFERENCES accounts(id),
    CONSTRAINT chk_usage_quantity_positive CHECK (quantity > 0)
);

CREATE TABLE IF NOT EXISTS payments (
    id VARCHAR(64) PRIMARY KEY,
    invoice_id VARCHAR(64) NOT NULL,
    amount DECIMAL(12, 2) NOT NULL,
    currency CHAR(3) NOT NULL DEFAULT 'USD',
    status ENUM('CAPTURED', 'FAILED', 'REFUNDED') NOT NULL DEFAULT 'CAPTURED',
    idempotency_key VARCHAR(128) UNIQUE,
    reference VARCHAR(128),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_payments_invoice FOREIGN KEY (invoice_id) REFERENCES invoices(id),
    CONSTRAINT chk_payment_amount_positive CHECK (amount > 0)
);

INSERT IGNORE INTO accounts (id, name, email, plan_tier) VALUES
('acc_enterprise_01', 'Northwind Cloud Systems', 'billing@northwind.example', 'ENTERPRISE'),
('acc_growth_02', 'Meridian Telemetry Labs', 'finance@meridian.example', 'GROWTH'),
('acc_starter_03', 'Harbor Analytics Inc.', 'ap@harbor.example', 'STARTER');
