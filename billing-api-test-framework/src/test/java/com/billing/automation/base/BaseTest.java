package com.billing.automation.base;

import com.billing.automation.client.BillingApiClient;
import com.billing.automation.db.DatabaseHelper;
import org.testng.Assert;
import org.testng.annotations.AfterSuite;
import org.testng.annotations.BeforeSuite;

import java.sql.SQLException;

/**
 * Shared TestNG suite lifecycle handling REST Assured client initialization
 * and MySQL JDBC connection health verification.
 */
public abstract class BaseTest {

    protected static BillingApiClient apiClient;
    protected static DatabaseHelper db;

    @BeforeSuite(alwaysRun = true)
    public void beforeSuite() {
        apiClient = new BillingApiClient();
        db = new DatabaseHelper();
        Assert.assertTrue(db.isHealthy(), "MySQL database must be reachable via JDBC before executing suite");
    }

    @AfterSuite(alwaysRun = true)
    public void afterSuite() throws SQLException {
        if (db != null) {
            db.close();
        }
    }
}
