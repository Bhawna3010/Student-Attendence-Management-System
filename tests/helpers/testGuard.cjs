/**
 * Hardened Test Database Identity & Deployment Protection Guard
 * File: tests/helpers/testGuard.cjs
 *
 * Enforces fail-closed protection to ensure test suites can NEVER connect
 * to the production database or execute against an unapproved target.
 */

const REQUIRED_TEST_DB_NAME = "student_attendance_test";
const FORBIDDEN_DB_NAMES = new Set([
  "test",
  "admin",
  "local",
  "config",
  "student_attendance",
  "studentattendance",
  "production",
  "prod"
]);

/**
 * Sanitize a MongoDB connection string to mask user credentials.
 * @param {string} rawUri
 * @returns {string} Sanitized URI with masked credentials.
 */
function sanitizeMongoUri(rawUri) {
  if (!rawUri || typeof rawUri !== "string") return "[EMPTY_OR_INVALID_URI]";
  try {
    return rawUri.replace(/(mongodb(?:\+srv)?:\/\/)([^:]+):([^@]+)@/i, "$1***:***@");
  } catch (e) {
    return "[MALFORMED_URI_REDACTED]";
  }
}

/**
 * Extracts and validates the database name from a MongoDB URI path.
 * @param {string} rawUri
 * @returns {string} Extracted database name.
 */
function extractDatabaseName(rawUri) {
  if (!rawUri || typeof rawUri !== "string") {
    throw new Error("URI is missing or not a string.");
  }
  const trimmed = rawUri.trim();

  // Validate protocol
  const protoMatch = trimmed.match(/^mongodb(?:\+srv)?:\/\//i);
  if (!protoMatch) {
    throw new Error("URI does not start with 'mongodb://' or 'mongodb+srv://'.");
  }
  const withoutProto = trimmed.substring(protoMatch[0].length);

  // Separate authentication from hosts and path
  const atIndex = withoutProto.indexOf("@");
  const hostAndPath = atIndex !== -1 ? withoutProto.substring(atIndex + 1) : withoutProto;

  // Locate the slash separating hosts from the database path
  const slashIndex = hostAndPath.indexOf("/");
  if (slashIndex === -1) {
    throw new Error("No database path in URI (omitted slash). An empty database path defaults to production 'test'.");
  }

  const pathAndQuery = hostAndPath.substring(slashIndex + 1);
  const dbName = pathAndQuery.split("?")[0].split("#")[0].trim();

  if (!dbName || dbName.length === 0) {
    throw new Error("No database name in URI path. An empty database path defaults to production 'test'.");
  }

  return dbName;
}

/**
 * Abort test execution immediately with a safe, clear error message.
 * @param {string} message
 */
function failClosed(message) {
  const sanitized = sanitizeMongoUri(process.env.TEST_MONGO_URI);
  console.error(`\n===============================================================`);
  console.error(`[CRITICAL_TEST_GUARD_FAILURE]`);
  console.error(message);
  if (process.env.TEST_MONGO_URI) {
    console.error(`Target URI: ${sanitized}`);
  }
  console.error(`Database safety invariant violated. Execution halted immediately.`);
  console.error(`===============================================================\n`);

  if (process.env.TEST_GUARD_THROW_ON_FAIL === "true") {
    throw new Error(`CRITICAL_GUARD_FAILURE: ${message}`);
  }
  process.exit(1);
}

/**
 * Validates the provided test URI against strict safety criteria.
 * @param {string} testRawUri
 * @returns {{ verifiedTestDb: string, sanitizedUri: string }}
 */
function validateTestUri(testRawUri) {
  if (!testRawUri || typeof testRawUri !== "string" || testRawUri.trim().length === 0) {
    failClosed(
      "TEST_MONGO_URI is missing or empty. Fallback to production MONGO_URI or backend/.env is strictly forbidden."
    );
  }

  const trimmed = testRawUri.trim();
  const sanitized = sanitizeMongoUri(trimmed);

  // Extract database name from URI path
  let dbName;
  try {
    dbName = extractDatabaseName(trimmed);
  } catch (err) {
    failClosed(`Failed to parse TEST_MONGO_URI: ${err.message}`);
  }

  // Reject production / administrative database names
  if (FORBIDDEN_DB_NAMES.has(dbName.toLowerCase())) {
    failClosed(
      `TEST_MONGO_URI targets forbidden/production database '${dbName}'. Test execution is strictly forbidden.`
    );
  }

  // Require exact match for approved test database
  if (dbName !== REQUIRED_TEST_DB_NAME) {
    failClosed(
      `Target test database '${dbName}' is NOT the required isolated test database '${REQUIRED_TEST_DB_NAME}'. Execution aborted.`
    );
  }

  return { verifiedTestDb: dbName, sanitizedUri: sanitized };
}

/**
 * Enforces test environment constraints.
 * Fails closed immediately if constraints are violated.
 * @param {object} [mongooseInstance] Optional Mongoose instance to check active connection.
 * @returns {{ verifiedTestDb: string, sanitizedUri: string }}
 */
function enforceTestEnvironment(mongooseInstance) {
  if (process.env.NODE_ENV === "production") {
    failClosed("Test execution halted because NODE_ENV is set to 'production'!");
  }

  // Strictly require and validate TEST_MONGO_URI
  const testUri = process.env.TEST_MONGO_URI;
  const validated = validateTestUri(testUri);

  // If Mongoose is already connected, verify active database matches parsed test database
  if (mongooseInstance && mongooseInstance.connection && mongooseInstance.connection.readyState === 1) {
    const activeDbName = mongooseInstance.connection.db ? mongooseInstance.connection.db.databaseName : null;
    if (activeDbName && activeDbName !== validated.verifiedTestDb) {
      failClosed(
        `Mongoose active connection is '${activeDbName}', expected '${validated.verifiedTestDb}'. Aborting.`
      );
    }
  }

  return validated;
}

// Auto-enforce on load unless explicitly deferred or testing
if (process.env.TEST_GUARD_SKIP_AUTO_ENFORCE !== "true") {
  enforceTestEnvironment();
}

module.exports = {
  REQUIRED_TEST_DB_NAME,
  FORBIDDEN_DB_NAMES,
  sanitizeMongoUri,
  extractDatabaseName,
  validateTestUri,
  enforceTestEnvironment,
  failClosed,
};
