/**
 * Test Environment Bootstrap & Module Path Resolver
 * File: tests/helpers/testEnv.cjs
 *
 * Provides deterministic module path resolution for all test suites
 * located in tests/ subdirectories, ensuring access to backend/node_modules.
 *
 * Enforces fail-closed test database isolation via testGuard.cjs.
 * Strictly prohibits loading backend/.env or falling back to production MONGO_URI.
 */
const path = require("path");
const Module = require("module");

// Safely configure DNS fallback for ISPs requiring external resolvers
try {
  require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {
  // Ignored in environments where custom DNS servers are restricted
}

// Resolve absolute path to backend
const backendRoot = path.resolve(__dirname, "../../backend");
const backendServerPath = path.join(backendRoot, "server.js");
const backendAppPath = path.join(backendRoot, "app.js");
const backendNodeModules = path.join(backendRoot, "node_modules");

// Seamless fallback resolution to backend/node_modules for third-party packages
const originalResolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  try {
    return originalResolveFilename(request, parent, isMain, options);
  } catch (err) {
    // If a package (non-relative) cannot be found from the test's directory, resolve from backend
    if (!request.startsWith(".") && !request.startsWith("/") && !request.startsWith("\\") && !request.includes(":\\")) {
      try {
        return originalResolveFilename(
          request,
          {
            id: "backend-bridge",
            filename: backendServerPath,
            paths: Module._nodeModulePaths(backendRoot),
          },
          isMain,
          options
        );
      } catch (innerErr) {
        throw err;
      }
    }
    throw err;
  }
};

// DO NOT LOAD backend/.env!
// Production .env loading in test execution is strictly forbidden.

// If tests/.env.test exists, it can be loaded for non-database test credentials
try {
  const testEnvFilePath = path.resolve(__dirname, "../.env.test");
  const fs = require("fs");
  if (fs.existsSync(testEnvFilePath)) {
    const dotenv = require("dotenv");
    dotenv.config({ path: testEnvFilePath });
  }
} catch (e) {
  // Ignore if optional .env.test is missing
}

// Fallback test secrets for JWT and Audit HMAC if not already supplied
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-key-32-chars-long!!";
process.env.AUDIT_HMAC_SECRET = process.env.AUDIT_HMAC_SECRET || "test-audit-hmac-secret-key-32-chars!";

// Enforce Fail-Closed Test Guard
const testGuard = require("./testGuard.cjs");
const validated = testGuard.enforceTestEnvironment();

// Unconditionally set test environment and override MONGO_URI
process.env.NODE_ENV = "test";
process.env.MONGO_URI = process.env.TEST_MONGO_URI;

module.exports = {
  backendRoot,
  backendNodeModules,
  serverPath: backendServerPath,
  appPath: backendAppPath,
  resolveBackend: (...parts) => path.join(backendRoot, ...parts),
  testGuard,
  validated,
};
