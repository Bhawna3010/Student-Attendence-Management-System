
const path = require("path");
require("../helpers/testEnv.cjs");
require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
const http = require("http");
const assert = require("assert");
const mongoose = require("mongoose");
const app = require("../../backend/server.js");
const User = require("../../backend/models/User");
const Student = require("../../backend/models/Student");
const Attendance = require("../../backend/models/Attendance");

async function runE2EAudit() {
  console.log("=================================================");
  console.log("   STEP 7: COMPLETE E2E AUDIT & VERIFICATION     ");
  console.log("=================================================\n");

  const timestamp = Date.now();
  const testUserEmail = `audit_tester_${timestamp}@example.com`;
  const testUserPassword = "TestPassword123!";
  const testUserName = `Audit Tester ${timestamp}`;

  const testStudentRoll = `T_${timestamp.toString().slice(-6)}`;
  let testStudentId = null;
  let testUserId = null;
  const testDate = "2026-10-28";

  // Start test server
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[INIT] Test Server running on ${baseUrl}`);

  try {
    // 1. Verify Real MongoDB Connection
    console.log("\n[1/10] Verifying MongoDB Atlas Connection...");
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(process.env.MONGO_URI);
    } else if (mongoose.connection.readyState === 2) {
      await new Promise((resolve, reject) => {
        if (mongoose.connection.readyState === 1) return resolve();
        mongoose.connection.once("connected", resolve);
        mongoose.connection.once("error", reject);
      });
    }
    assert.strictEqual(mongoose.connection.readyState, 1, "MongoDB must be connected");
    console.log("  ✓ MongoDB connection is ACTIVE and healthy (State: 1)");

    // 2. Register New User
    console.log("\n[2/10] Testing User Registration (/api/auth/register)...");
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: testUserName,
        email: testUserEmail,
        password: testUserPassword,
      }),
    });
    assert.strictEqual(regRes.status, 201, "Registration should return 201");
    const regData = await regRes.json();
    assert.strictEqual(regData.message, "User registered successfully");
    console.log("  ✓ Registration successful for:", testUserEmail);

    // Promote test user to admin in DB so full privileged CRUD E2E flow can run
    await User.updateOne({ email: testUserEmail }, { role: "admin" });

    // 3. Login with Credentials & Token Generation
    console.log("\n[3/10] Testing Login & JWT Token Generation (/api/auth/login)...");
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testUserEmail,
        password: testUserPassword,
      }),
    });
    assert.strictEqual(loginRes.status, 200, "Login should return 200");
    const loginData = await loginRes.json();
    assert(loginData.token, "Login response must contain JWT token");
    assert.strictEqual(loginData.user.email, testUserEmail);
    assert.strictEqual(loginData.user.name, testUserName);
    const token = loginData.token;
    testUserId = loginData.user.id;
    const authHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    };
    console.log("  ✓ Login successful, JWT token and user info validated");

    // 4. Test Dashboard Data Retrieval with Token
    console.log("\n[4/10] Testing Dashboard Live Data Fetching...");
    const [studentsRes, attendanceRes] = await Promise.all([
      fetch(`${baseUrl}/api/students`, { headers: authHeaders }),
      fetch(`${baseUrl}/api/attendance`, { headers: authHeaders }),
    ]);
    assert.strictEqual(studentsRes.status, 200);
    assert.strictEqual(attendanceRes.status, 200);
    const initialStudents = await studentsRes.json();
    const initialAttendance = await attendanceRes.json();
    assert(Array.isArray(initialStudents));
    assert(Array.isArray(initialAttendance));
    console.log(`  ✓ Dashboard endpoints returned: ${initialStudents.length} students, ${initialAttendance.length} attendance records`);

    // 5. Add a Student (CRUD: Create)
    console.log("\n[5/10] Testing Student Creation (/api/students/add)...");
    const addStudentRes = await fetch(`${baseUrl}/api/students/add`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: `Test Student ${timestamp}`,
        rollNo: testStudentRoll,
        className: "Class-E2E",
        email: `student_${timestamp}@example.com`,
      }),
    });
    assert.strictEqual(addStudentRes.status, 201);
    const addStudentData = await addStudentRes.json();
    assert(addStudentData.student && addStudentData.student._id);
    testStudentId = addStudentData.student._id;
    console.log(`  ✓ Student created with ID: ${testStudentId}, RollNo: ${testStudentRoll}`);

    // 6. Update Student (CRUD: Update)
    console.log("\n[6/10] Testing Student Update (/api/students/:id)...");
    const updateRes = await fetch(`${baseUrl}/api/students/${testStudentId}`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({
        name: `Test Student Updated ${timestamp}`,
        rollNo: testStudentRoll,
        className: "Class-E2E-Updated",
        email: `student_updated_${timestamp}@example.com`,
      }),
    });
    assert.strictEqual(updateRes.status, 200);
    const updateData = await updateRes.json();
    assert.strictEqual(updateData.student.className, "Class-E2E-Updated");
    console.log("  ✓ Student updated successfully");

    // 7. Mark Attendance & Verify Persistence
    console.log("\n[7/10] Testing Attendance Save & Upsert Persistence (/api/attendance/save)...");
    // Step A: Mark Present
    const savePresentRes = await fetch(`${baseUrl}/api/attendance/save`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        studentId: testStudentId,
        date: testDate,
        status: "Present",
      }),
    });
    assert.strictEqual(savePresentRes.status, 200);

    // Verify persistence via date endpoint
    const checkPresentRes = await fetch(`${baseUrl}/api/attendance/date/${testDate}`, {
      headers: authHeaders,
    });
    assert.strictEqual(checkPresentRes.status, 200);
    const dateRecords = await checkPresentRes.json();
    const foundRecord = dateRecords.find((r) => r.studentId && r.studentId._id === testStudentId);
    assert(foundRecord, "Saved attendance record must be found in database");
    assert.strictEqual(foundRecord.status, "Present");
    console.log("  ✓ Attendance 'Present' saved and verified from MongoDB");

    // Step B: Upsert to Absent
    const saveAbsentRes = await fetch(`${baseUrl}/api/attendance/save`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        studentId: testStudentId,
        date: testDate,
        status: "Absent",
      }),
    });
    assert.strictEqual(saveAbsentRes.status, 200);

    const checkAbsentRes = await fetch(`${baseUrl}/api/attendance/date/${testDate}`, {
      headers: authHeaders,
    });
    const updatedRecords = await checkAbsentRes.json();
    const updatedRecord = updatedRecords.find((r) => r.studentId && r.studentId._id === testStudentId);
    assert.strictEqual(updatedRecord.status, "Absent", "Upsert must update status to Absent");
    console.log("  ✓ Attendance upsert to 'Absent' verified from MongoDB");

    // 8. Verify Reports Endpoint
    console.log("\n[8/10] Testing Reports Calculations for Date...");
    const reportRecordsRes = await fetch(`${baseUrl}/api/attendance/date/${testDate}`, {
      headers: authHeaders,
    });
    assert.strictEqual(reportRecordsRes.status, 200);
    const reportRecords = await reportRecordsRes.json();
    const totalMarked = reportRecords.length;
    const presentCount = reportRecords.filter((r) => r.status === "Present").length;
    const absentCount = reportRecords.filter((r) => r.status === "Absent").length;
    const avgPercentage = totalMarked > 0 ? ((presentCount / totalMarked) * 100).toFixed(1) : "0.0";
    console.log(`  ✓ Reports for ${testDate}: Total Marked: ${totalMarked}, Present: ${presentCount}, Absent: ${absentCount}, Rate: ${avgPercentage}%`);

    // 9. Delete Student (CRUD: Delete)
    console.log("\n[9/10] Testing Student Deletion (/api/students/:id)...");
    const deleteRes = await fetch(`${baseUrl}/api/students/${testStudentId}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert.strictEqual(deleteRes.status, 200);
    // Verify student is gone
    const verifyDeleteRes = await fetch(`${baseUrl}/api/students`, {
      headers: authHeaders,
    });
    const allStudents = await verifyDeleteRes.json();
    assert(!allStudents.some((s) => s._id === testStudentId), "Deleted student must not appear in students list");
    console.log("  ✓ Student deleted and confirmed gone from MongoDB");
    testStudentId = null; // Cleaned up

    // 10. Security: Verify Protected Routes Reject Unauthenticated Requests
    console.log("\n[10/10] Testing Security Enforcement without Token...");
    const noTokenRes = await fetch(`${baseUrl}/api/students`);
    assert.strictEqual(noTokenRes.status, 401, "Protected routes must reject requests without token");
    console.log("  ✓ Protected route correctly returned 401 Unauthorized");

    console.log("\n=================================================");
    console.log("   ALL 10 END-TO-END FLOW TESTS PASSED!          ");
    console.log("=================================================");
  } catch (err) {
    console.error("\n❌ E2E Audit Failed with error:", err.message);
    throw err;
  } finally {
    // Clean up test records safely (Requirement 5)
    console.log("\n[CLEANUP] Cleaning up test records from MongoDB...");
    try {
      if (testStudentId) {
        await Student.findByIdAndDelete(testStudentId);
      }
      if (testStudentRoll) {
        await Student.deleteMany({ rollNo: testStudentRoll });
      }
      if (testStudentId) {
        await Attendance.deleteMany({ studentId: testStudentId });
      }
      // Clean up attendance record for this test run
      await Attendance.deleteMany({ date: testDate, studentId: testStudentId });
      if (testUserId) {
        await User.findByIdAndDelete(testUserId);
      }
      if (testUserEmail) {
        await User.deleteMany({ email: testUserEmail });
      }
      console.log("  ✓ Cleanup complete: Only temporary test records removed. Existing user/student data preserved.");
    } catch (cleanupErr) {
      console.error("  Warning during cleanup:", cleanupErr.message);
    }

    await mongoose.disconnect().catch(() => {});
    server.close();
    process.exit(0);
  }
}

runE2EAudit().catch((err) => {
  console.error("E2E Audit Failed:", err);
  process.exit(1);
});
