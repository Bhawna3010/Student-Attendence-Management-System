/**
 * Phase 1 RBAC Automated Test Suite
 * Tests Admin, Teacher, and Student permissions, public registration boundaries,
 * route protections, and backwards compatibility with existing users.
 */
require("../../helpers/testEnv.cjs");

const path = require("path");
const http = require("http");
const assert = require("assert");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const app = require("../../../backend/server.js");
const User = require("../../../backend/models/User");
const Student = require("../../../backend/models/Student");
const Attendance = require("../../../backend/models/Attendance");

async function runRBACTests() {
  console.log("=================================================");
  console.log("   PHASE 1: ROLE-BASED ACCESS CONTROL (RBAC)     ");
  console.log("   COMPREHENSIVE AUTOMATED VERIFICATION SUITE    ");
  console.log("=================================================\n");

  // Connect to the isolated test database (testEnv.cjs points MONGO_URI at TEST_MONGO_URI)
  await mongoose.connect(process.env.MONGO_URI);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[INIT] Test Server running at ${baseUrl}`);

  const testTimestamp = Date.now();
  const testIdsToClean = {
    userIds: [],
    studentIds: [],
    attendanceIds: [],
  };

  try {
    // -----------------------------------------------------------------
    // TEST 1: Public Registration Boundary: Cannot Register as Admin
    // -----------------------------------------------------------------
    console.log("\n[1/12] Testing Public Registration Admin Restriction...");
    {
      const res = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Attacker",
          email: `attacker_${testTimestamp}@example.com`,
          password: "password123",
          role: "admin",
        }),
      });

      assert.strictEqual(res.status, 400, "Registration with role 'admin' must return HTTP 400");
      const data = await res.json();
      assert(data.message.includes("prohibited"), "Should explicitly prohibit admin self-registration");
      console.log("  ✓ PASS: Public registration as 'admin' was strictly rejected (HTTP 400).");
    }

    // -----------------------------------------------------------------
    // TEST 2: Public Registration of Student & Default Role
    // -----------------------------------------------------------------
    console.log("\n[2/12] Testing Student Registration & Default Role...");
    let studentUser;
    {
      // Registration without role field should default to 'student'
      const resDefault = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `Student Tester ${testTimestamp}`,
          email: `student_${testTimestamp}@example.com`,
          password: "password123",
        }),
      });

      assert.strictEqual(resDefault.status, 201, "Registration should succeed with HTTP 201");
      const dataDefault = await resDefault.json();
      assert.strictEqual(dataDefault.user.role, "student", "Default role must be 'student'");
      testIdsToClean.userIds.push(dataDefault.user.id);
      studentUser = dataDefault.user;
      console.log(`  ✓ PASS: Registration without role defaulted to 'student' (id: ${studentUser.id}).`);
    }

    // -----------------------------------------------------------------
    // TEST 3: Public Registration of Teacher
    // -----------------------------------------------------------------
    console.log("\n[3/12] Testing Teacher Registration...");
    let teacherUser;
    {
      const res = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `Teacher Tester ${testTimestamp}`,
          email: `teacher_${testTimestamp}@example.com`,
          password: "password123",
          role: "teacher",
        }),
      });

      assert.strictEqual(res.status, 201);
      const data = await res.json();
      assert.strictEqual(data.user.role, "teacher", "Role must be 'teacher'");
      testIdsToClean.userIds.push(data.user.id);
      teacherUser = data.user;
      console.log(`  ✓ PASS: Public registration as 'teacher' succeeded (id: ${teacherUser.id}).`);
    }

    // -----------------------------------------------------------------
    // TEST 4: Login & JWT Token Payload Verification
    // -----------------------------------------------------------------
    console.log("\n[4/12] Testing Login & Role in JWT Payload...");
    let studentToken;
    let teacherToken;
    let adminToken;
    {
      // Login as student
      const resStudent = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: studentUser.email,
          password: "password123",
        }),
      });
      assert.strictEqual(resStudent.status, 200);
      const dataStudent = await resStudent.json();
      studentToken = dataStudent.token;
      assert.strictEqual(dataStudent.user.role, "student");

      const decodedStudent = jwt.decode(studentToken);
      assert.strictEqual(decodedStudent.role, "student", "JWT payload must contain role: 'student'");

      // Publicly registered teachers are pending until an admin approves them
      const resPending = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: teacherUser.email, password: "password123" }),
      });
      assert.strictEqual(resPending.status, 403, "Unapproved teacher login must be blocked (HTTP 403)");
      await User.updateOne({ _id: teacherUser.id }, { $set: { isApproved: true } });

      // Login as (now approved) teacher
      const resTeacher = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: teacherUser.email,
          password: "password123",
        }),
      });
      assert.strictEqual(resTeacher.status, 200);
      const dataTeacher = await resTeacher.json();
      teacherToken = dataTeacher.token;
      assert.strictEqual(dataTeacher.user.role, "teacher");

      // Provision Admin via JWT signing for testing admin privileges
      const adminUser = await User.create({
        name: `Admin Tester ${testTimestamp}`,
        email: `admin_${testTimestamp}@example.com`,
        password: "hashedpassword",
        role: "admin",
      });
      testIdsToClean.userIds.push(adminUser._id);

      adminToken = jwt.sign(
        { userId: adminUser._id, email: adminUser.email, role: "admin" },
        process.env.JWT_SECRET,
        { expiresIn: "1h" }
      );

      console.log("  ✓ PASS: Tokens issued with role properly embedded in JWT payload.");
    }

    // -----------------------------------------------------------------
    // TEST 5: Backwards Compatibility for Existing Users
    // -----------------------------------------------------------------
    console.log("\n[5/12] Testing Backwards Compatibility for Existing Users...");
    {
      const existingUser = await User.findOne({ email: "amit@example.com" });
      if (existingUser) {
        assert(
          ["admin", "teacher", "student"].includes(existingUser.role),
          "Existing user must have a valid role assigned by migration"
        );
        console.log(`  ✓ PASS: Existing user (${existingUser.email}) verified with role: '${existingUser.role}'.`);
      } else {
        console.log("  ℹ Note: Existing test user 'amit@example.com' not in DB, skipping specific record check.");
      }
    }

    // -----------------------------------------------------------------
    // TEST 6: Unauthenticated & Invalid Token Rejections (HTTP 401)
    // -----------------------------------------------------------------
    console.log("\n[6/12] Testing Unauthenticated & Invalid Token Rejections...");
    {
      const resNoToken = await fetch(`${baseUrl}/api/students`);
      assert.strictEqual(resNoToken.status, 401, "Request without token must return 401");

      const resBadToken = await fetch(`${baseUrl}/api/students`, {
        headers: { Authorization: "Bearer invalid.token.payload" },
      });
      assert.strictEqual(resBadToken.status, 401, "Request with invalid token must return 401");
      console.log("  ✓ PASS: Unauthenticated and malformed tokens rejected with HTTP 401.");
    }

    // -----------------------------------------------------------------
    // TEST 7: Admin Permissions (Full CRUD & Access)
    // -----------------------------------------------------------------
    console.log("\n[7/12] Testing Administrator Full Access...");
    let testStudentId;
    {
      // 1. Add student as Admin
      const resAdd = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: `Admin Created Student ${testTimestamp}`,
          rollNo: `ADM_${testTimestamp.toString().slice(-5)}`,
          className: "B.Tech CSE",
          email: studentUser.email, // Link to our test student for Test 11
        }),
      });
      assert.strictEqual(resAdd.status, 201, "Admin should be able to create students");
      const addData = await resAdd.json();
      testStudentId = addData.student._id;
      testIdsToClean.studentIds.push(testStudentId);

      // 2. View all students as Admin
      const resGet = await fetch(`${baseUrl}/api/students`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(resGet.status, 200);

      // 3. Mark attendance as Admin
      const resAtt = await fetch(`${baseUrl}/api/attendance/save`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          studentId: testStudentId,
          date: "2026-11-04",
          status: "Present",
        }),
      });
      assert.strictEqual(resAtt.status, 200);
      const attData = await resAtt.json();
      testIdsToClean.attendanceIds.push(attData.attendance._id);

      // 4. Access Admin User List
      const resAdminUsers = await fetch(`${baseUrl}/api/admin/users`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(resAdminUsers.status, 200, "Admin can access /api/admin/users");

      console.log("  ✓ PASS: Administrator possesses full access across all operations.");
    }

    // -----------------------------------------------------------------
    // TEST 8: Teacher Authorized Access (Mark Attendance, View Roster)
    // -----------------------------------------------------------------
    console.log("\n[8/12] Testing Teacher Authorized Operations...");
    {
      // Teacher can view students roster
      const resGet = await fetch(`${baseUrl}/api/students`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(resGet.status, 200);

      // Teacher can mark/update attendance
      const resAtt = await fetch(`${baseUrl}/api/attendance/save`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${teacherToken}`,
        },
        body: JSON.stringify({
          studentId: testStudentId,
          date: "2026-11-04",
          status: "Absent",
        }),
      });
      assert.strictEqual(resAtt.status, 200);

      console.log("  ✓ PASS: Teacher authorized to mark attendance and view student roster.");
    }

    // -----------------------------------------------------------------
    // TEST 9: Teacher Forbidden Access (Cannot Delete Students or Access Admin)
    // -----------------------------------------------------------------
    console.log("\n[9/12] Testing Teacher Forbidden Operations (HTTP 403)...");
    {
      // Teacher cannot delete student records
      const resDelete = await fetch(`${baseUrl}/api/students/${testStudentId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(resDelete.status, 403, "Teacher must be denied DELETE /api/students/:id (HTTP 403)");
      const delData = await resDelete.json();
      assert(delData.message.includes("Forbidden"), "Response message must specify Forbidden");

      // Teacher cannot access Admin endpoints
      const resAdmin = await fetch(`${baseUrl}/api/admin/users`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.strictEqual(resAdmin.status, 403, "Teacher must be denied /api/admin/users (HTTP 403)");

      console.log("  ✓ PASS: Teacher denied student deletion and admin management (HTTP 403).");
    }

    // -----------------------------------------------------------------
    // TEST 10: Student Forbidden Access (Cannot Mark Attendance or View All)
    // -----------------------------------------------------------------
    console.log("\n[10/12] Testing Student Forbidden Operations (HTTP 403)...");
    {
      // Student cannot view institution-wide student roster
      const resGetStudents = await fetch(`${baseUrl}/api/students`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.strictEqual(resGetStudents.status, 403, "Student must be denied GET /api/students (HTTP 403)");

      // Student cannot add students
      const resAdd = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({ name: "Fake", rollNo: "999", className: "X", email: "f@x.com" }),
      });
      assert.strictEqual(resAdd.status, 403, "Student must be denied POST /api/students/add (HTTP 403)");

      // Student cannot delete students
      const resDelete = await fetch(`${baseUrl}/api/students/${testStudentId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.strictEqual(resDelete.status, 403, "Student must be denied DELETE /api/students/:id (HTTP 403)");

      // Student cannot mark or manipulate attendance
      const resSaveAtt = await fetch(`${baseUrl}/api/attendance/save`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({ studentId: testStudentId, date: "2026-11-04", status: "Present" }),
      });
      assert.strictEqual(resSaveAtt.status, 403, "Student must be denied POST /api/attendance/save (HTTP 403)");

      // Student cannot view college-wide attendance list
      const resGetAllAtt = await fetch(`${baseUrl}/api/attendance`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.strictEqual(resGetAllAtt.status, 403, "Student must be denied GET /api/attendance (HTTP 403)");

      console.log("  ✓ PASS: Student strictly blocked from administrative and faculty operations (HTTP 403).");
    }

    // -----------------------------------------------------------------
    // TEST 11: Student Own-Data Access (Personal Profile & Attendance)
    // -----------------------------------------------------------------
    console.log("\n[11/12] Testing Student Own-Data Access...");
    {
      // Student can view their own profile
      const resProfile = await fetch(`${baseUrl}/api/students/profile/me`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.strictEqual(resProfile.status, 200, "Student should be able to fetch their own profile");
      const profileData = await resProfile.json();
      assert.strictEqual(profileData.email, studentUser.email);

      // Student can view their own attendance history & stats
      const resMyAtt = await fetch(`${baseUrl}/api/attendance/my-attendance`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.strictEqual(resMyAtt.status, 200, "Student should be able to fetch /my-attendance");
      const myAttData = await resMyAtt.json();
      assert(myAttData.stats, "Response must include attendance stats");
      assert(Array.isArray(myAttData.attendance), "Response must include attendance array");

      console.log(`  ✓ PASS: Student successfully accessed personal profile & attendance (total sessions: ${myAttData.stats.total}).`);
    }

    // -----------------------------------------------------------------
    // TEST 12: Admin Deletes Student (Verified Privileged Deletion)
    // -----------------------------------------------------------------
    console.log("\n[12/12] Testing Admin Deletion of Student Record...");
    {
      const resDelete = await fetch(`${baseUrl}/api/students/${testStudentId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(resDelete.status, 200, "Admin can delete student");
      console.log("  ✓ PASS: Admin successfully executed student deletion.");
    }

    console.log("\n=================================================");
    console.log("   ALL 12 RBAC AUTOMATED TESTS PASSED (100%)!    ");
    console.log("=================================================");
  } finally {
    // Clean up only temporary test records created during this run
    console.log("\n[CLEANUP] Cleaning up temporary test records...");
    try {
      if (testIdsToClean.userIds.length > 0) {
        await User.deleteMany({ _id: { $in: testIdsToClean.userIds } });
      }
      if (testIdsToClean.studentIds.length > 0) {
        await Student.deleteMany({ _id: { $in: testIdsToClean.studentIds } });
      }
      if (testIdsToClean.attendanceIds.length > 0) {
        await Attendance.deleteMany({ _id: { $in: testIdsToClean.attendanceIds } });
      }
      console.log("  ✓ Cleanup complete: All temporary test records removed. Existing data preserved.");
    } catch (cleanupErr) {
      console.error("Cleanup warning:", cleanupErr.message);
    }

    await mongoose.disconnect().catch(() => {});
    server.close();
  }
}

runRBACTests().catch((err) => {
  console.error("RBAC Test suite failed:", err);
  process.exit(1);
});

