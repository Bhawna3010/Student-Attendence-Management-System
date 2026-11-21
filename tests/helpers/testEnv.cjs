/**
 * Test Environment Bootstrap & Module Path Resolver
 * File: tests/helpers/testEnv.cjs
 *
 * Provides deterministic module path resolution for all test suites
 * located in tests/ subdirectories, ensuring access to backend/node_modules
 * and backend/.env without altering production code.
 */
const path = require("path");
const Module = require("module");

// Resolve absolute path to backend
const backendRoot = path.resolve(__dirname, "../../backend");
const backendServerPath = path.join(backendRoot, "server.js");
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

// Load backend/.env
try {
  const dotenv = require("dotenv");
  dotenv.config({ path: path.join(backendRoot, ".env") });
} catch (e) {
  // Ignore if dotenv cannot be loaded
}

module.exports = {
  backendRoot,
  backendNodeModules,
  serverPath: backendServerPath,
  resolveBackend: (...parts) => path.join(backendRoot, ...parts),
};
