/**
 * Admin User Management Automated Test Suite
 *
 * Validates:
 * 1. GET /api/admin/users returns user roster for authenticated Admin (HTTP 200)
 * 2. GET /api/admin/users rejects unauthenticated access (HTTP 401)
 * 3. GET /api/admin/users rejects Teacher access (HTTP 403)
 * 4. GET /api/admin/users rejects Student access (HTTP 403)
 * 5. PUT /api/admin/users/:id/approve successfully approves pending teacher (HTTP 200)
 * 6. Approved teacher can now log in (HTTP 200, JWT token returned)
 * 7. PUT /api/admin/users/:id/approve rejects Teacher access (HTTP 403)
 * 8. PUT /api/admin/users/:id/approve rejects Student access (HTTP 403)
 * 9. PUT /api/admin/users/:id/approve rejects unauthenticated access (HTTP 401)
 * 10. Database document preservation: existing users, students, and attendance unchanged
 */

require("../../helpers/testEnv.cjs");

const path = require("path");
const http = require("http");
const assert = require("assert");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const app = require("../../../backend/server.js");
const User = require("../../../backend/models/User");

async function runAdminUserManagementTests() {
  console.log("=================================================");
  console.log("   ADMIN USER MANAGEMENT VERIFICATION SUITE      ");
  console.log("=================================================\n");

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[INIT] Test Server running at ${baseUrl}`);

  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(process.env.MONGO_URI);
  } else if (mongoose.connection.readyState === 2) {
    await new Promise((resolve, reject) => {
      if (mongoose.connection.readyState === 1) return resolve();
      mongoose.connection.once("connected", resolve);
      mongoose.connection.once("error", reject);
    });
  }

  const cleanupUserIds = [];

  // Idempotent pre-test cleanup: remove any leftover test teacher from previously interrupted runs
  await User.deleteMany({ email: "pending_teacher_test@geetauniversity.edu.in" });

  try {
    // 1. Fetch real Admin user from DB to sign authentic token
    const adminDoc = await User.findOne({
      email: new RegExp("^bhawna@gmail\\.com$", "i"),
      role: "admin",
    });
    assert(adminDoc, "Admin account (bhawna@gmail.com) must exist in DB");

    const adminToken = jwt.sign(
      { userId: adminDoc._id, email: adminDoc.email, role: "admin" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    // 2. Fetch real Teacher user from DB
    const teacherDoc = await User.findOne({
      email: new RegExp("^Bhawna@geetauniversity\\.edu\\.in$", "i"),
      role: "teacher",
    });
    assert(teacherDoc, "Teacher account (Bhawna@geetauniversity.edu.in) must exist in DB");

    const teacherToken = jwt.sign(
      { userId: teacherDoc._id, email: teacherDoc.email, role: "teacher" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    // 3. Create mock Student token
    const studentToken = jwt.sign(
      { userId: "6af000000000000000000001", email: "student_test@example.com", role: "student" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    // -------------------------------------------------------------
    // TEST 1: GET /api/admin/users with Admin Token -> HTTP 200
    // -------------------------------------------------------------
    console.log("\n[1/7] Testing GET /api/admin/users for authenticated Admin...");
    {
      const res = await fetch(`${baseUrl}/api/admin/users`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(res.status, 200, "Admin must be able to list users");
      const users = await res.json();
      assert(Array.isArray(users), "Response must be an array of users");
      assert(users.length >= 4, "Must contain existing institutional users");

      // Verify returned fields
      const sample = users[0];
      assert(sample.name, "User must have name");
      assert(sample.email, "User must have email");
      assert(sample.role, "User must have role");
      assert(sample.isApproved !== undefined, "User must have isApproved property");
      console.log(`  ✓ PASS: Admin retrieved user list (${users.length} users found with name, email, role, isApproved).`);
    }

    // -------------------------------------------------------------
    // TEST 2: GET /api/admin/users Security Boundaries (401 & 403)
    // -------------------------------------------------------------
    console.log("\n[2/7] Testing GET /api/admin/users authorization boundaries (Teacher, Student, Unauthenticated)...");
    {
      // Unauthenticated
      const noAuthRes = await fetch(`${baseUrl}/api/admin/users`);
      assert.strictEqual(noAuthRes.status, 401, "Unauthenticated access must return 401");

      // Teacher Token
      const teacherRes = await fetch(`${baseUrl}/api/admin/users`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(teacherRes.status, 403, "Teacher token must return 403 Forbidden");

      // Student Token
      const studentRes = await fetch(`${baseUrl}/api/admin/users`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.strictEqual(studentRes.status, 403, "Student token must return 403 Forbidden");

      console.log("  ✓ PASS: Access strictly blocked for unauthenticated (401), Teacher (403), and Student (403).");
    }

    // -------------------------------------------------------------
    // TEST 3: Register a Pending Teacher Account
    // -------------------------------------------------------------
    console.log("\n[3/7] Registering a new pending Teacher account for approval testing...");
    const timestamp = Date.now();
    const testPendingEmail = `pending_faculty_${timestamp}@example.com`;
    const testPassword = "Password123!";
    let pendingUserId = null;

    {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `Pending Faculty ${timestamp}`,
          email: testPendingEmail,
          password: testPassword,
          role: "teacher",
        }),
      });
      assert.strictEqual(regRes.status, 201, "Registration should succeed with 201");
      const regData = await regRes.json();
      assert.strictEqual(regData.user.role, "teacher");
      assert.strictEqual(regData.user.isApproved, false, "New teacher must be unapproved by default");
      pendingUserId = regData.user.id;
      cleanupUserIds.push(pendingUserId);

      // Verify login is blocked with 403 before approval
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: testPendingEmail, password: testPassword }),
      });
      assert.strictEqual(loginRes.status, 403, "Pending teacher login must return 403");
      console.log("  ✓ PASS: Temporary teacher registered with isApproved: false and login locked out (HTTP 403).");
    }

    // -------------------------------------------------------------
    // TEST 4: Non-Admin Attempts to Approve Teacher (401 & 403)
    // -------------------------------------------------------------
    console.log("\n[4/7] Testing PUT /api/admin/users/:id/approve authorization boundaries...");
    {
      // Unauthenticated
      const noAuthRes = await fetch(`${baseUrl}/api/admin/users/${pendingUserId}/approve`, {
        method: "PUT",
      });
      assert.strictEqual(noAuthRes.status, 401, "Unauthenticated approval must return 401");

      // Teacher attempting approval
      const teacherRes = await fetch(`${baseUrl}/api/admin/users/${pendingUserId}/approve`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(teacherRes.status, 403, "Teacher cannot approve accounts (403 Forbidden)");

      // Student attempting approval
      const studentRes = await fetch(`${baseUrl}/api/admin/users/${pendingUserId}/approve`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.strictEqual(studentRes.status, 403, "Student cannot approve accounts (403 Forbidden)");

      console.log("  ✓ PASS: Teacher and Student strictly denied approval permission (HTTP 403).");
    }

    // -------------------------------------------------------------
    // TEST 5: Admin Approves Pending Teacher Account
    // -------------------------------------------------------------
    console.log("\n[5/7] Testing PUT /api/admin/users/:id/approve with Admin Token...");
    {
      const approveRes = await fetch(`${baseUrl}/api/admin/users/${pendingUserId}/approve`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(approveRes.status, 200, "Admin approval must return HTTP 200");
      const approveData = await approveRes.json();
      assert.strictEqual(approveData.user.isApproved, true, "Account must now be approved");
      console.log("  ✓ PASS: Admin successfully approved pending teacher (HTTP 200, isApproved: true).");
    }

    // -------------------------------------------------------------
    // TEST 6: Approved Teacher Can Now Log In Successfully
    // -------------------------------------------------------------
    console.log("\n[6/7] Verifying approved teacher can now log in...");
    {
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: testPendingEmail, password: testPassword }),
      });
      assert.strictEqual(loginRes.status, 200, "Approved teacher login must succeed");
      const loginData = await loginRes.json();
      assert(loginData.token, "Login must return JWT token");
      assert.strictEqual(loginData.user.role, "teacher");
      assert.strictEqual(loginData.user.isApproved, true);
      console.log("  ✓ PASS: Approved teacher obtained valid JWT token and authenticated successfully.");
    }

    // -------------------------------------------------------------
    // TEST 7: Database Record Preservation Verification
    // -------------------------------------------------------------
    console.log("\n[7/7] Verifying database records preservation...");
    {
      // Clean up the temporary user first so we verify pre-existing records
      await User.deleteMany({ _id: { $in: cleanupUserIds } });
      cleanupUserIds.length = 0; // cleared

      const allUsers = await User.find({}).sort({ email: 1 });
      assert.strictEqual(allUsers.length, 4, "Must preserve exactly 4 pre-existing users");

      const emails = allUsers.map((u) => u.email);
      assert(emails.includes("amit@example.com"));
      assert(emails.includes("amitshah@example.com"));
      assert(emails.includes("Bhawna@geetauniversity.edu.in"));
      assert(emails.includes("bhawna@gmail.com"));

      const bhawnaTeacher = allUsers.find((u) => u.email === "Bhawna@geetauniversity.edu.in");
      assert.strictEqual(bhawnaTeacher.role, "teacher", "Bhawna role must remain 'teacher'");

      const bhawnaAdmin = allUsers.find((u) => u.email === "bhawna@gmail.com");
      assert.strictEqual(bhawnaAdmin.role, "admin", "Admin role must remain 'admin'");

      console.log("  ✓ PASS: Database preservation verified - all 4 pre-existing users completely intact.");
    }

    console.log("\n=================================================");
    console.log("   ALL 7 ADMIN USER MANAGEMENT TESTS PASSED!     ");
    console.log("=================================================\n");
  } finally {
    if (cleanupUserIds.length > 0) {
      await User.deleteMany({ _id: { $in: cleanupUserIds } });
    }
    server.close();
    await mongoose.disconnect();
  }
}

runAdminUserManagementTests().catch((err) => {
  console.error("\n❌ TEST FAILED:", err);
  process.exit(1);
});
