/**
 * Full Regression Runner
 * File: tests/run_all.cjs
 *
 * Re-seeds the isolated test database with the regression baseline before
 * every suite (suites assume that exact starting state), runs each suite in
 * its own process, and prints a pass/fail matrix.
 *
 * Usage (from repo root):  npm --prefix backend run test:all
 * Optional: node tests/run_all.cjs phase2c e2e   (run only matching suites)
 */
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const backendDir = path.join(root, "backend");
const testEnv = path.join(__dirname, "helpers", "testEnv.cjs");
const seeder = path.join(__dirname, "helpers", "seed_regression_baseline.cjs");

const SUITES = [
  ["auth", "backend/auth/test_backend_auth.cjs"],
  ["rbac", "backend/auth/test_rbac_phase1.cjs"],
  ["security", "backend/auth/test_rbac_security.cjs"],
  ["teacher-login", "backend/auth/test_teacher_login_fix.cjs"],
  ["admin-users", "backend/auth/test_admin_user_management.cjs"],
  ["phase2a", "backend/phase-2a/test_phase_2a.cjs"],
  ["phase2b", "backend/phase-2b/test_phase_2b_apis.cjs"],
  ["phase2c", "backend/phase-2c/test_phase_2c_attendance.cjs"],
  ["phase2d", "backend/phase-2d/test_phase_2d_frontend_integration.cjs"],
  ["phase2e-step1", "backend/phase-2e/test_phase_2e_student_enrollment.cjs"],
  ["phase2e-step2", "backend/phase-2e/test_phase_2e_step2_academic_ui.cjs"],
  ["phase2e-step3", "backend/phase-2e/test_phase_2e_step3_timetable.cjs"],
  ["phase2e-step4", "backend/phase-2e/test_phase_2e_step4_dashboard.cjs"],
  ["phase2e-step5a", "backend/phase-2e/test_phase_2e_step5a_csv_export.cjs"],
  ["phase2e-step5b", "backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs"],
  ["audit-inmemory", "backend/phase-2e/test_audit_chain_inmemory.cjs"],
  ["e2e", "integration/test_e2e_flow.cjs"],
  ["qr-attendance", "backend/features/test_qr_attendance.cjs"],
  ["analytics", "backend/features/test_analytics.cjs"],
  ["notifications", "backend/features/test_notifications.cjs"],
  ["parent-portal", "backend/features/test_parent_portal.cjs"],
  ["leaves", "backend/features/test_leaves.cjs"],
  ["substitutions", "backend/features/test_substitutions.cjs"],
];

const filters = process.argv.slice(2);
const selected = filters.length ? SUITES.filter(([n]) => filters.some((f) => n.includes(f))) : SUITES;
const verbose = process.env.VERBOSE === "1";

function run(args, label) {
  const r = spawnSync(process.execPath, args, {
    cwd: backendDir,
    encoding: "utf8",
    timeout: 300000,
    env: { ...process.env, DOTENV_CONFIG_QUIET: "true" },
  });
  const out = (r.stdout || "") + (r.stderr || "");
  if (verbose || r.status !== 0) {
    console.log(`----- ${label} output (last 40 lines) -----`);
    console.log(out.split(/\r?\n/).slice(-40).join("\n"));
  }
  return r.status === 0;
}

const results = [];
for (const [name, file] of selected) {
  process.stdout.write(`\n▶ ${name} ... `);
  if (!run(["-r", testEnv, seeder], `${name} (seed)`)) {
    results.push([name, "SEED FAILED"]);
    console.log("SEED FAILED");
    continue;
  }
  const ok = run(["-r", testEnv, path.join(__dirname, file)], name);
  results.push([name, ok ? "PASS" : "FAIL"]);
  console.log(ok ? "PASS" : "FAIL");
}

// Leave the test database in its clean baseline state
run(["-r", testEnv, seeder], "final reseed");

console.log("\n================ REGRESSION MATRIX ================");
for (const [n, s] of results) console.log(`${s === "PASS" ? "✅" : "❌"} ${n.padEnd(18)} ${s}`);
const failed = results.filter(([, s]) => s !== "PASS").length;
console.log(`\n${results.length - failed}/${results.length} suites passed.`);
process.exit(failed ? 1 : 0);
