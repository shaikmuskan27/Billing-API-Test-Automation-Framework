# Billing API Test Automation Framework

Automated end-to-end REST API test framework built with **Java 17**, **TestNG**, **REST Assured**, **MySQL (JDBC)**, **Docker**, and **Jenkins**.

Validates a billing-style REST API covering **invoices**, **metered usage**, and **payments** across **35 automated functional, integration, negative, edge-case, and security test cases**, verifying MySQL database state via parameterized JDBC queries after every API call.

## Key Capabilities

- **35 Automated Test Cases** organized across 4 TestNG test classes (`testng.xml`):
  - `InvoiceApiTests` (10 tests): CRUD lifecycle, status transitions, voiding, zero/negative amounts, penny/cap boundaries, malformed JSON payloads, and 404 handling.
  - `UsageApiTests` (8 tests): Metered usage ingestion, period aggregation, usage-to-invoice generation integration, duplicate event deduplication, zero/negative/ceiling quantities, and invalid period validation.
  - `PaymentApiTests` (9 tests): Full/partial payments, `Idempotency-Key` duplicate replay protection, 409 conflict on already-paid invoices, overpayment rejection, zero/negative/penny amounts, currency mismatch, and refund ledger reversal.
  - `SecurityAndAuthTests` (8 tests): Missing Authorization header (401), expired tokens (401), tampered tokens (401), read-only role RBAC enforcement (403), SQL injection attempts across query params, path params, and JSON payloads, plus XSS payload rejection.
- **Post-API MySQL Verification via JDBC**: `DatabaseHelper` executes parameterized SQL queries (`PreparedStatement`) directly against MySQL 8.0 after API requests to verify row creation, balances, status transitions, deduplication, and table integrity.
- **Dockerized Jenkins CI/CD Pipeline**: `Jenkinsfile` and `jenkins/Dockerfile` run the entire MySQL + Billing API + Maven TestNG suite in isolated Docker containers on every commit and on a **nightly cron-triggered regression schedule (`H 2 * * *`)**.

## Project Structure

```text
billing-api-test-automation-framework/
├── pom.xml
├── testng.xml
├── Dockerfile
├── docker-compose.yml
├── Jenkinsfile
├── jenkins/
│   └── Dockerfile
├── mysql/
│   └── init.sql
├── mock-billing-api/
│   ├── Dockerfile
│   ├── package.json
│   └── server.js
├── .github/workflows/
│   └── nightly-regression.yml
└── src/test/
    ├── resources/config.properties
    └── java/com/billing/automation/
        ├── base/BaseTest.java
        ├── client/BillingApiClient.java
        ├── config/ConfigManager.java
        ├── db/DatabaseHelper.java
        ├── models/BillingPayloads.java
        └── tests/
            ├── InvoiceApiTests.java
            ├── UsageApiTests.java
            ├── PaymentApiTests.java
            └── SecurityAndAuthTests.java
```

## Quick Start (Docker)

Run MySQL 8.0, the Billing REST API service, and all 35 Java/TestNG tests in a single command:

```bash
docker compose up -d --build mysql billing-api
docker compose --profile test run --rm test-runner
```

TestNG and Surefire reports are written to `target/surefire-reports/`.

## Local Maven Execution

```bash
mvn clean test \
  -Dapi.baseUrl=http://localhost:8080/billing/v1 \
  -Ddb.url="jdbc:mysql://localhost:3306/billing_db?useSSL=false&allowPublicKeyRetrieval=true" \
  -Ddb.username=billing_user \
  -Ddb.password=billing_pass
```

## Running the Dockerized Jenkins Pipeline

```bash
docker compose --profile ci up -d --build jenkins
```

Open Jenkins at `http://localhost:8081`, create a Multibranch or Pipeline job pointing to `https://github.com/shaikmuskan27/Billing-API-Test-Automation-Framework` using `Jenkinsfile`, and the nightly regression trigger (`H 2 * * *`) will activate automatically.
