package com.billing.automation.config;

import java.io.IOException;
import java.io.InputStream;
import java.util.Properties;

/**
 * Centralized configuration loader that resolves values in precedence order:
 * 1. JVM System Properties (-Dapi.baseUrl=...)
 * 2. Environment Variables (API_BASE_URL, DB_URL, etc.)
 * 3. classpath config.properties defaults
 */
public final class ConfigManager {

    private static final Properties PROPERTIES = new Properties();

    static {
        try (InputStream stream = ConfigManager.class.getClassLoader().getResourceAsStream("config.properties")) {
            if (stream != null) {
                PROPERTIES.load(stream);
            }
        } catch (IOException e) {
            throw new IllegalStateException("Failed to load config.properties", e);
        }
    }

    private ConfigManager() {
    }

    public static String get(String key, String envVarName) {
        String sysProp = System.getProperty(key);
        if (sysProp != null && !sysProp.isBlank()) {
            return sysProp.trim();
        }
        String envVal = System.getenv(envVarName);
        if (envVal != null && !envVal.isBlank()) {
            return envVal.trim();
        }
        String fileVal = PROPERTIES.getProperty(key);
        if (fileVal == null) {
            throw new IllegalArgumentException("Missing configuration property: " + key);
        }
        return fileVal.trim();
    }

    public static String getApiBaseUrl() {
        return get("api.baseUrl", "API_BASE_URL");
    }

    public static String getAdminToken() {
        return get("auth.adminToken", "AUTH_ADMIN_TOKEN");
    }

    public static String getReadonlyToken() {
        return get("auth.readonlyToken", "AUTH_READONLY_TOKEN");
    }

    public static String getExpiredToken() {
        return get("auth.expiredToken", "AUTH_EXPIRED_TOKEN");
    }

    public static String getDbUrl() {
        return get("db.url", "DB_URL");
    }

    public static String getDbUsername() {
        return get("db.username", "DB_USERNAME");
    }

    public static String getDbPassword() {
        return get("db.password", "DB_PASSWORD");
    }
}
