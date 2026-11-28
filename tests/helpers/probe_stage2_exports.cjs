/**
 * Phase 2E Step 5C Stage 2 — Dedicated HTTP Verification Probe
 * File: tests/helpers/probe_stage2_exports.cjs
 *
 * Verifies the running test server on port 5000 over standard HTTP.
 * Strictly decoupled: ZERO database connections, ZERO server spawns,
 * ZERO dotenv loading, ZERO hardcoded credentials.
 */

const readline = require("node:readline");

const BASE_URL = "http://localhost:5000";

// Helper: Interactive Visible Prompt
function ask(query) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(query, (ans) => {
      rl.close();
      resolve(ans.trim());
    });
  });
}

// Helper: Interactive Masked Password Prompt
function askHidden(query) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl.question(query, (ans) => {
        rl.close();
        resolve(ans.trim());
      });
      return;
    }

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const stdin = process.stdin;
    process.stdout.write(query);
    stdin.resume();
    stdin.setRawMode(true);

    let password = "";
    const onData = (chunk) => {
      const ch = chunk.toString();
      if (ch === "\r" || ch === "\n" || ch === "\u0004") {
        stdin.setRawMode(false);
        stdin.removeListener("data", onData);
        process.stdout.write("\n");
        rl.close();
        resolve(password.trim());
      } else if (ch === "\u0003") {
        process.exit(1);
      } else if (ch === "\b" || ch === "\x7f") {
        if (password.length > 0) {
          password = password.slice(0, -1);
        }
      } else {
        password += ch;
      }
    };
    stdin.on("data", onData);
  });
}

// Helper: Secure Credential Acquisition without Logging Secrets
async function getCredentials(role) {
  const envEmailKey = `${role.toUpperCase()}_EMAIL`;
  const envPassKey = `${role.toUpperCase()}_PASSWORD`;

  let email = process.env[envEmailKey];
  let password = process.env[envPassKey];

  if (!email) {
    const defaultEmail = role === "admin" ? "bhawna@gmail.com" : "bhawna@geetauniversity.edu.in";
    email = await ask(`Enter ${role} email [${defaultEmail}]: `);
    if (!email) email = defaultEmail;
  }

  if (!password) {
    password = await askHidden(`Enter password for ${email}: `);
  }

  return { email, password };
}

// Helper: HTTP Request with Timeout and Secret Masking
async function request(pathUrl, options = {}) {
  const url = `${BASE_URL}${pathUrl}`;
  const timeoutMs = options.timeout || 10000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    const buffer = Buffer.from(await res.arrayBuffer());
    const text = buffer.toString("utf8");
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // Non-JSON response (e.g. CSV stream)
    }
    return {
      status: res.status,
      headers: res.headers,
      buffer,
      text,
      json,
    };
  } finally {
    clearTimeout(timer);
  }
}

// Helper: UTF-8 BOM Detection
function hasUtf8Bom(buffer) {
  return buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf;
}

// Test Assertion Counter
let passedChecks = 0;
let totalChecks = 0;
function check(condition, message) {
  totalChecks++;
  if (condition) {
    passedChecks++;
    console.log(`  ✓ [PASS] ${message}`);
  } else {
    console.error(`  ❌ [FAIL] ${message}`);
    throw new Error(`Probe check failed: ${message}`);
  }
}

async function runProbe() {
  console.log("=================================================================");
  console.log("🛡️  PHASE 2E STEP 5C STAGE 2: HTTP VERIFICATION PROBE");
  console.log(`   Target Server: ${BASE_URL}`);
  console.log("=================================================================\n");

  // ===================================================================
  // PHASE 1: Server Health Probe (Read-Only)
  // ===================================================================
  console.log("--- PHASE 1: SERVER HEALTH & ISOLATION PRE-CHECK ---");
  const healthRes = await request("/");
  check(healthRes.status === 200, "Health check GET / responds with HTTP 200");
  check(healthRes.json?.status === "ok", "Server confirms active status ('ok')");
  console.log();

  // ===================================================================
  // PHASE 2: Unauthenticated Lockout Checks (HTTP 401, Non-Mutating)
  // ===================================================================
  console.log("--- PHASE 2: UNAUTHENTICATED LOCKOUT VERIFICATION (HTTP 401) ---");
  const exportUrls = [
    "/api/export/attendance/period-wise",
    "/api/export/attendance/summary",
    "/api/export/attendance/defaulters",
    "/api/export/students/directory",
    "/api/audit-logs",
    "/api/audit-logs/verify-chain",
  ];

  for (const endpoint of exportUrls) {
    const unauthRes = await request(endpoint);
    check(
      unauthRes.status === 401,
      `Unauthenticated ${endpoint} rejected with HTTP 401 Unauthorized`
    );
  }
  console.log();

  // ===================================================================
  // PHASE 3: Teacher Authorization & Lockout Checks (HTTP 403)
  // ===================================================================
  console.log("--- PHASE 3: TEACHER AUTHORIZATION & LOCKOUT CHECKS ---");
  console.log("[NOTICE] Teacher login initiates an AUTH_LOGIN audit event in student_attendance_test.");
  const teacherCreds = await getCredentials("teacher");

  const teacherLoginRes = await request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(teacherCreds),
  });

  check(teacherLoginRes.status === 200, "Teacher authentication successful (HTTP 200)");
  const teacherToken = teacherLoginRes.json?.token;
  check(Boolean(teacherToken), "Teacher JWT token received [TOKEN VALUE REDACTED]");

  const teacherAuthHeaders = { Authorization: `Bearer ${teacherToken}` };

  // Teacher should be forbidden from Student Directory export
  const teacherDirRes = await request("/api/export/students/directory", {
    headers: teacherAuthHeaders,
  });
  check(
    teacherDirRes.status === 403,
    "Teacher access to Student Directory export rejected with HTTP 403 Forbidden"
  );

  // Teacher should be forbidden from Audit Logs
  const teacherAuditRes = await request("/api/audit-logs", {
    headers: teacherAuthHeaders,
  });
  check(
    teacherAuditRes.status === 403,
    "Teacher access to Audit Logs console rejected with HTTP 403 Forbidden"
  );

  // Teacher should be forbidden from Audit Chain Verification
  const teacherVerifyRes = await request("/api/audit-logs/verify-chain", {
    headers: teacherAuthHeaders,
  });
  check(
    teacherVerifyRes.status === 403,
    "Teacher access to Audit Chain Verification rejected with HTTP 403 Forbidden"
  );
  console.log();

  // ===================================================================
  // PHASE 4: Admin Authentication & Audit Immutability Guard
  // ===================================================================
  console.log("--- PHASE 4: ADMIN AUTHENTICATION & AUDIT IMMUTABILITY GUARD ---");
  console.log("[NOTICE] Admin login initiates an AUTH_LOGIN audit event in student_attendance_test.");
  const adminCreds = await getCredentials("admin");

  const adminLoginRes = await request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(adminCreds),
  });

  check(adminLoginRes.status === 200, "Admin authentication successful (HTTP 200)");
  const adminToken = adminLoginRes.json?.token;
  check(Boolean(adminToken), "Admin JWT token received [TOKEN VALUE REDACTED]");

  const adminAuthHeaders = { Authorization: `Bearer ${adminToken}` };

  // Immutability Guard: POST /api/audit-logs must return HTTP 405 Method Not Allowed
  const immutabilityRes = await request("/api/audit-logs", {
    method: "POST",
    headers: { ...adminAuthHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "FORBIDDEN_MUTATION_TEST" }),
  });
  check(
    immutabilityRes.status === 405,
    "Audit log mutation attempt rejected with HTTP 405 Method Not Allowed"
  );
  console.log();

  // ===================================================================
  // PHASE 5: Admin CSV Export Verification (Audit-Mutating on Test DB)
  // ===================================================================
  console.log("--- PHASE 5: CSV EXPORT STREAMING VERIFICATION ---");
  console.log("⚠️  MANDATORY SAFETY CONFIRMATION:");
  console.log("   The following 4 GET requests will stream CSV files and APPEND 4 audit records:");
  console.log("   - EXPORT_PERIOD_ATTENDANCE");
  console.log("   - EXPORT_ATTENDANCE_SUMMARY");
  console.log("   - EXPORT_DEFAULTER_LIST");
  console.log("   - EXPORT_STUDENT_DIRECTORY");
  console.log("   Target Database: student_attendance_test (STRICTLY ISOLATED)");

  if (process.env.CONFIRM_AUDIT_MUTATION !== "yes") {
    const proceed = await ask("Proceed with CSV export verification on student_attendance_test? (yes/no): ");
    if (proceed.toLowerCase() !== "yes" && proceed.toLowerCase() !== "y") {
      console.log("\n[ABORTED] Export verification cancelled by operator. Exiting cleanly.");
      process.exit(0);
    }
  }

  // 1. Period Attendance Ledger Export
  console.log("\nExecuting: GET /api/export/attendance/period-wise");
  const ledgerRes = await request("/api/export/attendance/period-wise", {
    headers: adminAuthHeaders,
  });
  check(ledgerRes.status === 200, "Period Attendance export responds with HTTP 200");
  check(hasUtf8Bom(ledgerRes.buffer), "Period Attendance CSV contains UTF-8 BOM");
  check(
    ledgerRes.text.includes("Date") && ledgerRes.text.includes("Period"),
    "Period Attendance CSV contains valid header columns"
  );

  // 2. Attendance Summary Export
  console.log("Executing: GET /api/export/attendance/summary");
  const summaryRes = await request("/api/export/attendance/summary", {
    headers: adminAuthHeaders,
  });
  check(summaryRes.status === 200, "Attendance Summary export responds with HTTP 200");
  check(hasUtf8Bom(summaryRes.buffer), "Attendance Summary CSV contains UTF-8 BOM");
  check(
    summaryRes.text.includes("Roll No") && summaryRes.text.includes("Attendance %"),
    "Attendance Summary CSV contains valid header columns"
  );

  // 3. Defaulter List Export
  console.log("Executing: GET /api/export/attendance/defaulters");
  const defaulterRes = await request("/api/export/attendance/defaulters", {
    headers: adminAuthHeaders,
  });
  check(defaulterRes.status === 200, "Defaulter List export responds with HTTP 200");
  check(hasUtf8Bom(defaulterRes.buffer), "Defaulter List CSV contains UTF-8 BOM");
  check(
    defaulterRes.text.includes("Shortfall %") || defaulterRes.text.includes("Roll No"),
    "Defaulter List CSV contains valid header columns"
  );

  // 4. Student Directory Export
  console.log("Executing: GET /api/export/students/directory");
  const directoryRes = await request("/api/export/students/directory", {
    headers: adminAuthHeaders,
  });
  check(directoryRes.status === 200, "Student Directory export responds with HTTP 200");
  check(hasUtf8Bom(directoryRes.buffer), "Student Directory CSV contains UTF-8 BOM");
  check(
    directoryRes.text.includes("Roll No") && directoryRes.text.includes("Full Name"),
    "Student Directory CSV contains valid header columns"
  );
  console.log();

  // ===================================================================
  // PHASE 6: Admin Audit Console & Cryptographic Chain Verification
  // ===================================================================
  console.log("--- PHASE 6: AUDIT CONSOLE & CRYPTOGRAPHIC CHAIN INTEGRITY ---");

  // 1. Query Paginated Audit Ledger
  const auditLogsRes = await request("/api/audit-logs?page=1&limit=25", {
    headers: adminAuthHeaders,
  });
  check(auditLogsRes.status === 200, "GET /api/audit-logs responds with HTTP 200");
  check(Array.isArray(auditLogsRes.json?.logs), "Audit logs payload contains 'logs' array");
  check(
    typeof auditLogsRes.json?.pagination?.total === "number",
    "Audit logs pagination total count verified"
  );

  const recentActions = auditLogsRes.json?.logs?.slice(0, 8).map((l) => l.action) || [];
  console.log(`  [INFO] Recent Audit Events at Chain Head: ${recentActions.slice(0, 4).join(", ")}`);

  // 2. Verify Cryptographic Chain Integrity
  const chainRes = await request("/api/audit-logs/verify-chain", {
    headers: adminAuthHeaders,
  });
  check(chainRes.status === 200, "GET /api/audit-logs/verify-chain responds with HTTP 200");
  check(
    chainRes.json?.verified === true,
    `Cryptographic chain verified: Head Sequence #${chainRes.json?.latestSequence}, Total Records: ${chainRes.json?.totalRecords}`
  );
  console.log();

  console.log("=================================================================");
  console.log(`🎉 ALL ${passedChecks}/${totalChecks} STAGE 2 VERIFICATION CHECKS PASSED`);
  console.log("   Isolated Test Database: student_attendance_test verified intact.");
  console.log("=================================================================\n");
}

if (require.main === module) {
  runProbe().catch((err) => {
    console.error("\n[CRITICAL_PROBE_ERROR]", err.message);
    process.exit(1);
  });
}

module.exports = { runProbe };
