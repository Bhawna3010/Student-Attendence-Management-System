/**
 * Phase 2E Step 2: Academic Master Management Console Integration Test Suite
 *
 * Validates:
 * 1. Admin Academic Master Data Aggregation (Sessions, Departments, Classes, Subjects, Slots, Assignments, Teacher Users)
 * 2. Academic Sessions Module: Create, Read, Update, Activate (`/activate`), Soft-Delete, Date Validation
 * 3. Departments Module: Create, Read, Update, Soft-Delete, Uppercase normalization, Duplicate Prevention
 * 4. Class Sections Module: Create, Read, Update, Soft-Delete, Foreign Key validation (Department, Session)
 * 5. Subjects Module: Create, Read, Update, Soft-Delete, Uppercase code, Theory/Practical enums
 * 6. Period Slots Module: Create, Read, Update, Soft-Delete, 24-hr `HH:mm` validation, isBreak flag
 * 7. Teacher Assignments Module: Create, Read, Update, Soft-Delete, Linking Teacher, Class, Subject & Session
 * 8. Strict RBAC Enforcement: Teachers and Unauthenticated users strictly locked out from modifying Academic Masters (HTTP 403 / 401)
 * 9. Institutional Data Preservation: 4 Users, 2 Students, 8 Legacy Attendances intact post-test
 */

try {
  require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {}

const path = require("path");
require("../../helpers/testEnv.cjs");
const http = require("http");
const assert = require("assert");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const app = require("../../../backend/server.js");
const User = require("../../../backend/models/User");
const Student = require("../../../backend/models/Student");
const Attendance = require("../../../backend/models/Attendance");
const AcademicSession = require("../../../backend/models/AcademicSession");
const Department = require("../../../backend/models/Department");
const ClassSection = require("../../../backend/models/ClassSection");
const Subject = require("../../../backend/models/Subject");
const PeriodSlot = require("../../../backend/models/PeriodSlot");
const TeacherAssignment = require("../../../backend/models/TeacherAssignment");

let server;
let baseUrl;

async function runPhase2EStep2Tests() {
  console.log("==================================================================");
  console.log("🧪 STARTING PHASE 2E STEP 2: ACADEMIC MASTER CONSOLE TEST SUITE");
  console.log("==================================================================\n");

  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(process.env.MONGO_URI);
  } else if (mongoose.connection.readyState === 2) {
    await new Promise((resolve, reject) => {
      if (mongoose.connection.readyState === 1) return resolve();
      mongoose.connection.once("connected", resolve);
      mongoose.connection.once("error", reject);
    });
  }

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[INIT] Academic Test Server active at ${baseUrl}\n`);

  // Track created IDs for strict cleanup
  const cleanup = {
    sessionIds: [],
    deptIds: [],
    classSectionIds: [],
    subjectIds: [],
    periodSlotIds: [],
    assignmentIds: [],
  };

  let totalAssertions = 0;
  function passedAssert(condition, message) {
    assert(condition, message);
    totalAssertions++;
  }

  try {
    const timestamp = Date.now();

    // -------------------------------------------------------------
    // 0. AUTHENTICATION SETUP & BASELINE VERIFICATION
    // -------------------------------------------------------------
    console.log("▶ [0/9] Setting up authentication & verifying DB baseline...");
    const adminDoc = await User.findOne({ role: "admin" });
    passedAssert(adminDoc, "Admin user must exist in database");

    const teacherDoc = await User.findOne({
      email: new RegExp("^Bhawna@geetauniversity\\.edu\\.in$", "i"),
      role: "teacher",
    });
    passedAssert(teacherDoc, "Teacher Bhawna must exist in database");

    const adminToken = jwt.sign(
      { userId: adminDoc._id.toString(), email: adminDoc.email, role: "admin" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const teacherToken = jwt.sign(
      { userId: teacherDoc._id.toString(), email: teacherDoc.email, role: "teacher" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    // Initial baseline counts
    const initUsers = await User.countDocuments();
    const initStudents = await Student.countDocuments();
    const initAttendances = await Attendance.countDocuments();
    const initLegacy = await Attendance.countDocuments({ isLegacy: true });
    const initSessions = await AcademicSession.countDocuments();
    const initDepts = await Department.countDocuments();
    const initClasses = await ClassSection.countDocuments();
    const initSubjects = await Subject.countDocuments();
    const initSlots = await PeriodSlot.countDocuments();
    const initAssignments = await TeacherAssignment.countDocuments();

    passedAssert(initUsers >= 4, `Expected at least 4 baseline users, found ${initUsers}`);
    passedAssert(initStudents >= 2, `Expected at least 2 baseline students, found ${initStudents}`);
    passedAssert(initAttendances >= 8, `Expected at least 8 baseline attendance records, found ${initAttendances}`);
    passedAssert(initLegacy >= 8, `Expected at least 8 legacy attendance records, found ${initLegacy}`);
    console.log(`  ✓ Pre-test DB counts recorded: Users=${initUsers}, Students=${initStudents}, Attendances=${initAttendances}, Sessions=${initSessions}, Depts=${initDepts}, Classes=${initClasses}, Subjects=${initSubjects}, Slots=${initSlots}, Assignments=${initAssignments}.\n`);

    // -------------------------------------------------------------
    // 1. DATA AGGREGATION FOR ACADEMIC UI CONSOLE
    // -------------------------------------------------------------
    console.log("▶ [1/9] Testing Academic UI Master Data Aggregation Endpoints...");
    {
      const endpoints = [
        "/api/academic/sessions",
        "/api/academic/departments",
        "/api/academic/classes",
        "/api/academic/subjects",
        "/api/academic/period-slots",
        "/api/academic/teacher-assignments",
        "/api/admin/users",
      ];

      for (const ep of endpoints) {
        const res = await fetch(`${baseUrl}${ep}`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        passedAssert(res.status === 200, `Admin GET ${ep} should return HTTP 200 (got ${res.status})`);
        const data = await res.json();
        passedAssert(Array.isArray(data), `Response for ${ep} should be an array`);
      }
      console.log("  ✓ All 7 academic master endpoints respond with 200 OK and valid JSON arrays.\n");
    }

    // -------------------------------------------------------------
    // 2. ACADEMIC SESSIONS MODULE
    // -------------------------------------------------------------
    console.log("▶ [2/9] Testing Academic Sessions Module (CRUD, Activate, Validation)...");
    let testSessionId;
    {
      // A. Date Validation Error (startDate >= endDate)
      const resInvalidDate = await fetch(`${baseUrl}/api/academic/sessions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: `Invalid-Session-${timestamp}`,
          startDate: "2027-06-30",
          endDate: "2027-01-01",
        }),
      });
      passedAssert(
        resInvalidDate.status === 400,
        `Expected 400 for startDate >= endDate, got ${resInvalidDate.status}`
      );

      // B. Create Valid Academic Session
      const resCreate = await fetch(`${baseUrl}/api/academic/sessions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: `Session-Test-${timestamp}`,
          startDate: "2027-08-01",
          endDate: "2028-05-31",
          isCurrent: false,
          status: "Active",
        }),
      });
      passedAssert(resCreate.status === 201, `Expected 201 on session creation, got ${resCreate.status}`);
      const createdSession = await resCreate.json();
      testSessionId = createdSession.session?._id || createdSession._id || createdSession.data?._id;
      passedAssert(testSessionId, "Created session must have an _id");
      cleanup.sessionIds.push(testSessionId);

      // C. Update Session
      const resUpdate = await fetch(`${baseUrl}/api/academic/sessions/${testSessionId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: `Session-Updated-${timestamp}`,
        }),
      });
      passedAssert(resUpdate.status === 200, `Expected 200 on session update, got ${resUpdate.status}`);
      const updatedSession = await resUpdate.json();
      const updatedName = updatedSession.session?.name || updatedSession.name || updatedSession.data?.name;
      passedAssert(updatedName === `Session-Updated-${timestamp}`, "Session name should be updated");

      // D. Activate Session Endpoint
      const resActivate = await fetch(`${baseUrl}/api/academic/sessions/${testSessionId}/activate`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      passedAssert(resActivate.status === 200, `Expected 200 on session activate, got ${resActivate.status}`);
      const activatedDoc = await AcademicSession.findById(testSessionId);
      passedAssert(activatedDoc.isCurrent === true, "Session should now have isCurrent: true");

      // Re-activate the original current session if needed
      const origSession = await AcademicSession.findOne({
        _id: { $ne: testSessionId },
        name: { $regex: /2026-2027/i },
      });
      if (origSession) {
        await AcademicSession.updateOne({ _id: origSession._id }, { $set: { isCurrent: true } });
        await AcademicSession.updateOne({ _id: testSessionId }, { $set: { isCurrent: false } });
      }

      // E. Soft Delete Session
      const resDelete = await fetch(`${baseUrl}/api/academic/sessions/${testSessionId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      passedAssert(resDelete.status === 200, `Expected 200 on session soft-delete, got ${resDelete.status}`);
      const deletedDoc = await AcademicSession.findById(testSessionId);
      passedAssert(deletedDoc.status === "Archived", "Session status should be 'Archived'");
      console.log("  ✓ Academic Sessions: validation, creation, update, activation, soft-delete verified.\n");
    }

    // -------------------------------------------------------------
    // 3. DEPARTMENTS MODULE
    // -------------------------------------------------------------
    console.log("▶ [3/9] Testing Departments Module (CRUD, Uppercase Code, Duplicate Check)...");
    let testDeptId;
    {
      const deptCode = `DEPT${String(timestamp).slice(-4)}`;

      // A. Create Department
      const resCreate = await fetch(`${baseUrl}/api/academic/departments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: `Department of Robotics ${timestamp}`,
          code: deptCode.toLowerCase(), // should be uppercased by backend
          status: "Active",
        }),
      });
      passedAssert(resCreate.status === 201, `Expected 201 on department creation, got ${resCreate.status}`);
      const createdDept = await resCreate.json();
      testDeptId = createdDept.department?._id || createdDept._id || createdDept.data?._id;
      passedAssert(testDeptId, "Created department must have an _id");
      cleanup.deptIds.push(testDeptId);

      const deptInDb = await Department.findById(testDeptId);
      passedAssert(deptInDb.code === deptCode.toUpperCase(), "Department code must be stored in UPPERCASE");

      // B. Prevent Duplicate Department Code
      const resDup = await fetch(`${baseUrl}/api/academic/departments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: `Duplicate Department ${timestamp}`,
          code: deptCode,
        }),
      });
      passedAssert(
        resDup.status === 400 || resDup.status === 409,
        `Expected 400 or 409 on duplicate department code, got ${resDup.status}`
      );

      // C. Update Department
      const resUpdate = await fetch(`${baseUrl}/api/academic/departments/${testDeptId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: `Department of Advanced Robotics ${timestamp}`,
        }),
      });
      passedAssert(resUpdate.status === 200, `Expected 200 on department update, got ${resUpdate.status}`);

      // D. Soft Delete Department
      const resDelete = await fetch(`${baseUrl}/api/academic/departments/${testDeptId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      passedAssert(resDelete.status === 200, `Expected 200 on department soft delete, got ${resDelete.status}`);
      const softDeletedDept = await Department.findById(testDeptId);
      passedAssert(softDeletedDept.status === "Inactive", "Department status should be 'Inactive'");
      console.log("  ✓ Departments: uppercase normalization, duplicate prevention, update, soft-delete verified.\n");
    }

    // -------------------------------------------------------------
    // 4. CLASS SECTIONS MODULE
    // -------------------------------------------------------------
    console.log("▶ [4/9] Testing Class Sections Module (CRUD, References, Validation)...");
    let testClassId;
    {
      const liveSession = await AcademicSession.findOne({ status: "Active" });
      const liveDept = await Department.findOne({ status: "Active" });

      // A. Missing required fields
      const resMissing = await fetch(`${baseUrl}/api/academic/classes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          degree: "B.Tech",
          // missing department, session, etc.
        }),
      });
      passedAssert(resMissing.status === 400, `Expected 400 on missing required fields, got ${resMissing.status}`);

      // B. Create Class Section
      const uniqueSection = "Y";
      const uniqueSemester = 6;
      const resCreate = await fetch(`${baseUrl}/api/academic/classes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: `B.Tech AI-${timestamp} - Sec ${uniqueSection}`,
          departmentId: liveDept._id,
          academicSessionId: liveSession._id,
          degree: "B.Tech",
          year: 2,
          semester: uniqueSemester,
          section: uniqueSection,
          capacity: 45,
          status: "Active",
        }),
      });
      passedAssert(resCreate.status === 201, `Expected 201 on class section creation, got ${resCreate.status}`);
      const createdClass = await resCreate.json();
      testClassId = createdClass.classSection?._id || createdClass._id || createdClass.data?._id;
      passedAssert(testClassId, "Created class section must have an _id");
      cleanup.classSectionIds.push(testClassId);

      // C. Update Class Section
      const resUpdate = await fetch(`${baseUrl}/api/academic/classes/${testClassId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          capacity: 55,
        }),
      });
      passedAssert(resUpdate.status === 200, `Expected 200 on class update, got ${resUpdate.status}`);
      const updatedClass = await ClassSection.findById(testClassId);
      passedAssert(updatedClass.capacity === 55, "Class capacity should be updated to 55");

      // D. Soft Delete Class Section
      const resDelete = await fetch(`${baseUrl}/api/academic/classes/${testClassId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      passedAssert(resDelete.status === 200, `Expected 200 on class soft delete, got ${resDelete.status}`);
      const softDeletedClass = await ClassSection.findById(testClassId);
      passedAssert(softDeletedClass.status === "Archived", "Class status should be 'Archived'");
      console.log("  ✓ Class Sections: validation, reference linking, capacity update, soft-delete verified.\n");
    }

    // -------------------------------------------------------------
    // 5. SUBJECTS MODULE
    // -------------------------------------------------------------
    console.log("▶ [5/9] Testing Subjects Module (CRUD, Theory/Practical, Credits, Code Normalization)...");
    let testSubId;
    {
      const liveSession = await AcademicSession.findOne({ status: "Active" });
      const liveDept = await Department.findOne({ status: "Active" });
      const subCode = `CS${String(timestamp).slice(-4)}`;

      // A. Create Subject
      const resCreate = await fetch(`${baseUrl}/api/academic/subjects`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: `Neural Networks ${timestamp}`,
          code: subCode.toLowerCase(), // should uppercase
          departmentId: liveDept._id,
          academicSessionId: liveSession._id,
          type: "Theory",
          credits: 4,
          weeklyLectures: 4,
          semester: 5,
          status: "Active",
        }),
      });
      passedAssert(resCreate.status === 201, `Expected 201 on subject creation, got ${resCreate.status}`);
      const createdSub = await resCreate.json();
      testSubId = createdSub.subject?._id || createdSub._id || createdSub.data?._id;
      passedAssert(testSubId, "Created subject must have an _id");
      cleanup.subjectIds.push(testSubId);

      const subInDb = await Subject.findById(testSubId);
      passedAssert(subInDb.code === subCode.toUpperCase(), "Subject code must be stored in UPPERCASE");
      passedAssert(subInDb.type === "Theory", "Subject type must be 'Theory'");

      // B. Update Subject (Switch to Practical and adjust credits)
      const resUpdate = await fetch(`${baseUrl}/api/academic/subjects/${testSubId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          type: "Practical",
          credits: 2,
          weeklyLectures: 3,
        }),
      });
      passedAssert(resUpdate.status === 200, `Expected 200 on subject update, got ${resUpdate.status}`);
      const updatedSub = await Subject.findById(testSubId);
      passedAssert(updatedSub.type === "Practical", "Subject type should now be 'Practical'");
      passedAssert(updatedSub.credits === 2, "Subject credits should be updated to 2");

      // C. Soft Delete Subject
      const resDelete = await fetch(`${baseUrl}/api/academic/subjects/${testSubId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      passedAssert(resDelete.status === 200, `Expected 200 on subject soft delete, got ${resDelete.status}`);
      const softDeletedSub = await Subject.findById(testSubId);
      passedAssert(softDeletedSub.status === "Inactive", "Subject status should be 'Inactive'");
      console.log("  ✓ Subjects: uppercase code, theory/practical enums, credits, soft-delete verified.\n");
    }

    // -------------------------------------------------------------
    // 6. PERIOD SLOTS MODULE
    // -------------------------------------------------------------
    console.log("▶ [6/9] Testing Period Slots Module (CRUD, 24h Time Format, isBreak)...");
    let testSlotId;
    {
      // A. Invalid Time Format Validation (e.g. invalid string)
      const resInvalidTime = await fetch(`${baseUrl}/api/academic/period-slots`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          periodNumber: 99,
          name: "Invalid Slot",
          startTime: "9:00", // invalid format, should be HH:mm like 09:00
          endTime: "10:00",
        }),
      });
      passedAssert(
        resInvalidTime.status === 400,
        `Expected 400 on malformed time format, got ${resInvalidTime.status}`
      );

      // B. Create Valid Period Slot (e.g. Lunch Break)
      const resCreate = await fetch(`${baseUrl}/api/academic/period-slots`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          periodNumber: 88,
          name: `Lunch Break ${timestamp}`,
          startTime: "13:00",
          endTime: "14:00",
          isBreak: true,
          status: "Active",
        }),
      });
      passedAssert(resCreate.status === 201, `Expected 201 on period slot creation, got ${resCreate.status}`);
      const createdSlot = await resCreate.json();
      testSlotId = createdSlot.slot?._id || createdSlot._id || createdSlot.data?._id;
      passedAssert(testSlotId, "Created period slot must have an _id");
      cleanup.periodSlotIds.push(testSlotId);

      const slotInDb = await PeriodSlot.findById(testSlotId);
      passedAssert(slotInDb.isBreak === true, "Slot should have isBreak: true");

      // C. Update Period Slot
      const resUpdate = await fetch(`${baseUrl}/api/academic/period-slots/${testSlotId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          endTime: "13:50",
        }),
      });
      passedAssert(resUpdate.status === 200, `Expected 200 on slot update, got ${resUpdate.status}`);
      const updatedSlot = await PeriodSlot.findById(testSlotId);
      passedAssert(updatedSlot.endTime === "13:50", "Slot endTime should be updated to 13:50");

      // D. Soft Delete Period Slot
      const resDelete = await fetch(`${baseUrl}/api/academic/period-slots/${testSlotId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      passedAssert(resDelete.status === 200, `Expected 200 on slot soft delete, got ${resDelete.status}`);
      const softDeletedSlot = await PeriodSlot.findById(testSlotId);
      passedAssert(softDeletedSlot.status === "Inactive", "Slot status should be 'Inactive'");
      console.log("  ✓ Period Slots: 24h format validation, isBreak flag, update, soft-delete verified.\n");
    }

    // -------------------------------------------------------------
    // 7. TEACHER ASSIGNMENTS MODULE
    // -------------------------------------------------------------
    console.log("▶ [7/9] Testing Teacher Assignments Module (CRUD, Linking, isPrimary)...");
    let testAssignId;
    {
      const liveSession = await AcademicSession.findOne({ status: "Active" });
      const liveClass = await ClassSection.findOne({ status: "Active" });
      const liveSubject = await Subject.findOne({ status: "Active" });
      const teacherAmit = await User.findOne({ email: "amit@example.com" });
      passedAssert(teacherAmit, "Teacher Amit must exist");

      // A. Create Teacher Assignment
      const resCreate = await fetch(`${baseUrl}/api/academic/teacher-assignments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          academicSessionId: liveSession._id,
          classSectionId: liveClass._id,
          subjectId: liveSubject._id,
          teacherId: teacherAmit._id,
          isPrimary: false,
          status: "Active",
        }),
      });
      passedAssert(
        resCreate.status === 201,
        `Expected 201 on teacher assignment creation, got ${resCreate.status}`
      );
      const createdAssign = await resCreate.json();
      testAssignId = createdAssign.assignment?._id || createdAssign._id || createdAssign.data?._id;
      passedAssert(testAssignId, "Created assignment must have an _id");
      cleanup.assignmentIds.push(testAssignId);

      // B. Update Teacher Assignment (Toggle isPrimary)
      const resUpdate = await fetch(`${baseUrl}/api/academic/teacher-assignments/${testAssignId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          isPrimary: true,
        }),
      });
      passedAssert(resUpdate.status === 200, `Expected 200 on assignment update, got ${resUpdate.status}`);
      const updatedAssign = await TeacherAssignment.findById(testAssignId);
      passedAssert(updatedAssign.isPrimary === true, "Assignment isPrimary should be true");

      // C. Soft Delete Teacher Assignment
      const resDelete = await fetch(`${baseUrl}/api/academic/teacher-assignments/${testAssignId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      passedAssert(resDelete.status === 200, `Expected 200 on assignment soft delete, got ${resDelete.status}`);
      const softDeletedAssign = await TeacherAssignment.findById(testAssignId);
      passedAssert(softDeletedAssign.status === "Inactive", "Assignment status should be 'Inactive'");
      console.log("  ✓ Teacher Assignments: full linking, isPrimary toggling, soft-delete verified.\n");
    }

    // -------------------------------------------------------------
    // 8. STRICT RBAC ENFORCEMENT & TEACHER SECURITY LOCKOUT
    // -------------------------------------------------------------
    console.log("▶ [8/9] Testing Strict RBAC Enforcement (Teacher & Unauthenticated Lockout)...");
    {
      const liveSession = await AcademicSession.findOne({ status: "Active" });
      const liveDept = await Department.findOne({ status: "Active" });
      const liveClass = await ClassSection.findOne({ status: "Active" });
      const liveSub = await Subject.findOne({ status: "Active" });
      const liveSlot = await PeriodSlot.findOne({ status: "Active" });

      const prohibitedTeacherMutations = [
        { method: "POST", path: "/api/academic/sessions", body: { name: "Hack Session" } },
        { method: "PUT", path: `/api/academic/sessions/${liveSession._id}`, body: { name: "Hack Session" } },
        { method: "PUT", path: `/api/academic/sessions/${liveSession._id}/activate` },
        { method: "DELETE", path: `/api/academic/sessions/${liveSession._id}` },

        { method: "POST", path: "/api/academic/departments", body: { name: "Hack Dept", code: "HACK" } },
        { method: "PUT", path: `/api/academic/departments/${liveDept._id}`, body: { name: "Hack Dept" } },
        { method: "DELETE", path: `/api/academic/departments/${liveDept._id}` },

        { method: "POST", path: "/api/academic/classes", body: { name: "Hack Class" } },
        { method: "PUT", path: `/api/academic/classes/${liveClass._id}`, body: { capacity: 999 } },
        { method: "DELETE", path: `/api/academic/classes/${liveClass._id}` },

        { method: "POST", path: "/api/academic/subjects", body: { name: "Hack Subject" } },
        { method: "PUT", path: `/api/academic/subjects/${liveSub._id}`, body: { credits: 99 } },
        { method: "DELETE", path: `/api/academic/subjects/${liveSub._id}` },

        { method: "POST", path: "/api/academic/period-slots", body: { name: "Hack Slot" } },
        { method: "PUT", path: `/api/academic/period-slots/${liveSlot._id}`, body: { name: "Hack Slot" } },
        { method: "DELETE", path: `/api/academic/period-slots/${liveSlot._id}` },

        { method: "POST", path: "/api/academic/teacher-assignments", body: { isPrimary: true } },
        { method: "GET", path: "/api/admin/users" },
        { method: "PUT", path: `/api/admin/users/${teacherDoc._id}/role`, body: { role: "admin" } },
      ];

      for (const req of prohibitedTeacherMutations) {
        // Test with Teacher Token -> MUST return HTTP 403 Forbidden
        const resTeacher = await fetch(`${baseUrl}${req.path}`, {
          method: req.method,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${teacherToken}`,
          },
          body: req.body ? JSON.stringify(req.body) : undefined,
        });
        passedAssert(
          resTeacher.status === 403,
          `Teacher MUST be denied ${req.method} ${req.path} with 403 (got ${resTeacher.status})`
        );

        // Test with No Token -> MUST return HTTP 401 Unauthorized
        const resUnauth = await fetch(`${baseUrl}${req.path}`, {
          method: req.method,
          headers: { "Content-Type": "application/json" },
          body: req.body ? JSON.stringify(req.body) : undefined,
        });
        passedAssert(
          resUnauth.status === 401,
          `Unauthenticated request MUST be denied ${req.method} ${req.path} with 401 (got ${resUnauth.status})`
        );
      }

      // Teachers CAN read academic masters for their view/attendance workflows
      const teacherReadRes = await fetch(`${baseUrl}/api/academic/classes`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      passedAssert(
        teacherReadRes.status === 200,
        `Teacher GET /api/academic/classes should return 200 OK (got ${teacherReadRes.status})`
      );

      console.log(`  ✓ Strict RBAC verified across ${prohibitedTeacherMutations.length} mutating endpoints.`);
      console.log("  ✓ Teacher locked out with HTTP 403; Unauthenticated locked out with HTTP 401.\n");
    }

    // -------------------------------------------------------------
    // 9. CLEANUP & INSTITUTIONAL DATA PRESERVATION
    // -------------------------------------------------------------
    console.log("▶ [9/9] Executing test teardown & checking database preservation...");
    await AcademicSession.deleteMany({ _id: { $in: cleanup.sessionIds } });
    await Department.deleteMany({ _id: { $in: cleanup.deptIds } });
    await ClassSection.deleteMany({ _id: { $in: cleanup.classSectionIds } });
    await Subject.deleteMany({ _id: { $in: cleanup.subjectIds } });
    await PeriodSlot.deleteMany({ _id: { $in: cleanup.periodSlotIds } });
    await TeacherAssignment.deleteMany({ _id: { $in: cleanup.assignmentIds } });

    const finalUsers = await User.countDocuments();
    const finalStudents = await Student.countDocuments();
    const finalAttendances = await Attendance.countDocuments();
    const finalLegacy = await Attendance.countDocuments({ isLegacy: true });
    const finalSessions = await AcademicSession.countDocuments();
    const finalDepts = await Department.countDocuments();
    const finalClasses = await ClassSection.countDocuments();
    const finalSubjects = await Subject.countDocuments();
    const finalSlots = await PeriodSlot.countDocuments();
    const finalAssignments = await TeacherAssignment.countDocuments();

    passedAssert(finalUsers === initUsers, `Users count changed: expected ${initUsers}, found ${finalUsers}`);
    passedAssert(finalStudents === initStudents, `Students count changed: expected ${initStudents}, found ${finalStudents}`);
    passedAssert(finalAttendances === initAttendances, `Attendances count changed: expected ${initAttendances}, found ${finalAttendances}`);
    passedAssert(finalLegacy === initLegacy, `Legacy count changed: expected ${initLegacy}, found ${finalLegacy}`);
    passedAssert(finalSessions === initSessions, `Sessions count changed: expected ${initSessions}, found ${finalSessions}`);
    passedAssert(finalDepts === initDepts, `Departments count changed: expected ${initDepts}, found ${finalDepts}`);
    passedAssert(finalClasses === initClasses, `ClassSections count changed: expected ${initClasses}, found ${finalClasses}`);
    passedAssert(finalSubjects === initSubjects, `Subjects count changed: expected ${initSubjects}, found ${finalSubjects}`);
    passedAssert(finalSlots === initSlots, `PeriodSlots count changed: expected ${initSlots}, found ${finalSlots}`);
    passedAssert(finalAssignments === initAssignments, `TeacherAssignments count changed: expected ${initAssignments}, found ${finalAssignments}`);

    // Verify institutional baseline records remain intact
    const baseSession = await AcademicSession.findOne({ name: "2026-2027", isCurrent: true, status: "Active" });
    passedAssert(baseSession !== null, "Baseline 2026-2027 session must remain active and intact");

    const baseDept = await Department.findOne({ code: "CSE", status: "Active" });
    passedAssert(baseDept !== null, "Baseline CSE department must remain intact");

    const baseClass = await ClassSection.findOne({ name: "B.Tech CSE - Sec A", status: "Active" });
    passedAssert(baseClass !== null, "Baseline B.Tech CSE - Sec A class must remain intact");

    const baseSub1 = await Subject.findOne({ code: "CS101", status: "Active" });
    passedAssert(baseSub1 !== null, "Baseline CS101 subject must remain intact");

    const baseSub2 = await Subject.findOne({ code: "CS102", status: "Active" });
    passedAssert(baseSub2 !== null, "Baseline CS102 subject must remain intact");

    console.log("  ✓ Post-test database preservation verified (Before vs After match):");
    console.log(`    - Users: ${finalUsers} / ${initUsers}`);
    console.log(`    - Students: ${finalStudents} / ${initStudents}`);
    console.log(`    - Total Attendances: ${finalAttendances} / ${initAttendances}`);
    console.log(`    - Legacy Attendances: ${finalLegacy} / ${initLegacy}`);
    console.log(`    - AcademicSessions: ${finalSessions} / ${initSessions}`);
    console.log(`    - Departments: ${finalDepts} / ${initDepts}`);
    console.log(`    - ClassSections: ${finalClasses} / ${initClasses}`);
    console.log(`    - Subjects: ${finalSubjects} / ${initSubjects}`);
    console.log(`    - PeriodSlots: ${finalSlots} / ${initSlots}`);
    console.log(`    - TeacherAssignments: ${finalAssignments} / ${initAssignments}\n`);

    console.log("==================================================================");
    console.log(`🎉 ALL ${totalAssertions} PHASE 2E STEP 2 TEST ASSERTIONS PASSED!`);
    console.log("==================================================================\n");
  } finally {
    try {
      if (cleanup.sessionIds.length > 0) await AcademicSession.deleteMany({ _id: { $in: cleanup.sessionIds } });
      if (cleanup.deptIds.length > 0) await Department.deleteMany({ _id: { $in: cleanup.deptIds } });
      if (cleanup.classSectionIds.length > 0) await ClassSection.deleteMany({ _id: { $in: cleanup.classSectionIds } });
      if (cleanup.subjectIds.length > 0) await Subject.deleteMany({ _id: { $in: cleanup.subjectIds } });
      if (cleanup.periodSlotIds.length > 0) await PeriodSlot.deleteMany({ _id: { $in: cleanup.periodSlotIds } });
      if (cleanup.assignmentIds.length > 0) await TeacherAssignment.deleteMany({ _id: { $in: cleanup.assignmentIds } });

      await AcademicSession.updateOne({ name: "2026-2027" }, { $set: { isCurrent: true, status: "Active" } });
    } catch (e) {
      console.error("Cleanup error in finally block:", e);
    }
    if (server) {
      server.close();
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

runPhase2EStep2Tests().catch((err) => {
  console.error("\n❌ PHASE 2E STEP 2 TEST FAILED:", err);
  process.exit(1);
});
