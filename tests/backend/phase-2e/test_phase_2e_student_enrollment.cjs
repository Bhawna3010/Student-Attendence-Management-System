/**
 * Automated Test Suite for Phase 2E Step 1:
 * Academic Student Enrollment & Teacher Scoping Verification
 *
 * Full Coverage for all 13 Required Scenarios:
 * 1. Student enrollment with valid academicSessionId and classSectionId.
 * 2. Synchronized departmentId and batch/semester from ClassSection.
 * 3. Enrollment rejection if session or classSection does not exist or is inactive/archived.
 * 4. Enrollment rejection if classSection does not belong to session.
 * 5. Duplicate rollNumber rejection within the same academicSessionId and classSectionId (case-insensitive create & update).
 * 6. Legacy compatibility: students without academicSessionId or classSectionId remain valid.
 * 7. Admin access to full student list across all sessions, classes, and legacy records.
 * 8. Teacher access scoped only to students in assigned class sections.
 * 9. Teacher with zero assignments receiving an empty array (HTTP 200).
 * 10. Teacher attempting to access unassigned class receiving HTTP 403 Forbidden (preventing IDOR).
 * 11. Student detail retrieval (GET /api/students/:id & /profile/me) scoped by role (Admin sees all, Teacher sees assigned, Student sees own profile, denies peer access).
 * 12. Student create, update and deletion restricted to Admin only (Teacher and Student receive HTTP 403 Forbidden).
 * 13. Invalid ObjectId format handling (HTTP 400).
 */

try {
  require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {}

const path = require("path");
const http = require("http");
require("../../helpers/testEnv.cjs");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const app = require("../../../backend/server");
const User = require("../../../backend/models/User");
const Student = require("../../../backend/models/Student");
const AcademicSession = require("../../../backend/models/AcademicSession");
const ClassSection = require("../../../backend/models/ClassSection");
const Department = require("../../../backend/models/Department");
const TeacherAssignment = require("../../../backend/models/TeacherAssignment");
const Attendance = require("../../../backend/models/Attendance");

let server;
let baseUrl;

let adminToken;
let assignedTeacherToken; // Bhawna (assigned to B.Tech CSE - Sec A)
let unassignedTeacherToken; // Amit (assigned to 0 classes)
let studentToken; // Live student 101 (Rahul Sharma)

let activeSession;
let cseDept;
let classSecA;
let otherClassSec;
let otherSession;
let archivedSession;
let archivedClassSec;

const createdStudentIds = [];
const createdClassIds = [];
const createdSessionIds = [];

let totalAssertions = 0;
function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  totalAssertions++;
}

async function runTests() {
  console.log("==================================================================");
  console.log("🧪 STARTING PHASE 2E STEP 1: COMPREHENSIVE 13-SCENARIO AUDIT SUITE");
  console.log("==================================================================\n");

  await mongoose.connect(process.env.MONGO_URI);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // -------------------------------------------------------------
    // INITIAL SETUP & BASELINE
    // -------------------------------------------------------------
    activeSession =
      (await AcademicSession.findOne({ isCurrent: true })) ||
      (await AcademicSession.findOne({ status: "Active" }));
    assert(activeSession, "Active academic session must exist");

    cseDept = await Department.findOne({ code: "CSE" });
    assert(cseDept, "CSE Department must exist");

    classSecA = await ClassSection.findOne({ name: "B.Tech CSE - Sec A" });
    assert(classSecA, "Class Section B.Tech CSE - Sec A must exist");

    const teacherBhawna = await User.findOne({
      email: new RegExp("^Bhawna@geetauniversity\\.edu\\.in$", "i"),
    });
    assert(teacherBhawna, "Teacher Bhawna must exist");

    const teacherAmit = await User.findOne({ email: "amit@example.com" });
    assert(teacherAmit, "Teacher Amit must exist");

    const adminUser = await User.findOne({ role: "admin" });
    assert(adminUser, "Admin user must exist");

    const liveStudent1 = await Student.findOne({ rollNo: "101" });
    assert(liveStudent1, "Live student 101 must exist");

    const liveStudent2 = await Student.findOne({ rollNo: "102" });
    assert(liveStudent2, "Live student 102 must exist");

    // Generate JWT Tokens
    adminToken = jwt.sign(
      { userId: adminUser._id.toString(), email: adminUser.email, role: "admin" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    assignedTeacherToken = jwt.sign(
      {
        userId: teacherBhawna._id.toString(),
        email: teacherBhawna.email,
        role: "teacher",
      },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    unassignedTeacherToken = jwt.sign(
      {
        userId: teacherAmit._id.toString(),
        email: teacherAmit.email,
        role: "teacher",
      },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    studentToken = jwt.sign(
      {
        userId: liveStudent1._id.toString(),
        email: liveStudent1.email,
        role: "student",
      },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    // Setup Secondary Session & Class for Mismatch & Multi-Class Testing
    otherSession = await AcademicSession.create({
      name: "TEST-SESSION-2027-2028-AUDIT",
      startDate: new Date("2027-08-01"),
      endDate: new Date("2028-05-31"),
      status: "Active",
    });
    createdSessionIds.push(otherSession._id);

    otherClassSec = await ClassSection.create({
      academicSessionId: otherSession._id,
      departmentId: cseDept._id,
      degree: "B.Tech",
      year: 1,
      semester: 2,
      section: "B",
      name: "TEST B.Tech CSE - Sec B",
      status: "Active",
    });
    createdClassIds.push(otherClassSec._id);

    // Setup Archived Session & Archived Class for Inactive Validation Testing
    archivedSession = await AcademicSession.create({
      name: "TEST-SESSION-ARCHIVED-AUDIT",
      startDate: new Date("2020-08-01"),
      endDate: new Date("2021-05-31"),
      status: "Archived",
    });
    createdSessionIds.push(archivedSession._id);

    archivedClassSec = await ClassSection.create({
      academicSessionId: activeSession._id,
      departmentId: cseDept._id,
      degree: "B.Tech",
      year: 4,
      semester: 8,
      section: "Z",
      name: "TEST B.Tech CSE - Archived Sec Z",
      status: "Archived",
    });
    createdClassIds.push(archivedClassSec._id);

    let createdPrimaryStudent;
    let createdOtherStudent;
    let createdLegacyStudent;

    // -------------------------------------------------------------
    // SCENARIO 1: Student Enrollment with Valid Academic Hierarchy
    // -------------------------------------------------------------
    console.log("▶ [1/13] Testing Student Enrollment with Valid Academic Hierarchy...");
    {
      const res = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: "Aakash Gupta",
          rollNo: "TEST-AUDIT-201",
          email: "aakash_audit@example.com",
          academicSessionId: activeSession._id,
          classSectionId: classSecA._id,
          status: "Active",
        }),
      });

      assert(res.status === 201, `Expected 201, got ${res.status}`);
      const data = await res.json();
      assert(data.student && data.student._id, "Student must be returned with an _id");
      assert(
        data.student.classSectionId.toString() === classSecA._id.toString(),
        "classSectionId must match enrolled class"
      );
      assert(
        data.student.academicSessionId.toString() === activeSession._id.toString(),
        "academicSessionId must match enrolled session"
      );

      createdPrimaryStudent = data.student;
      createdStudentIds.push(data.student._id);
      console.log("  ✓ Admin enrolled student with valid academicSessionId and classSectionId (HTTP 201).");
    }

    // -------------------------------------------------------------
    // SCENARIO 2: Synchronized departmentId and batch/semester from ClassSection
    // -------------------------------------------------------------
    console.log("▶ [2/13] Testing Synchronized Fields Derived from ClassSection...");
    {
      assert(
        createdPrimaryStudent.className === classSecA.name,
        `className must be derived from ClassSection: expected "${classSecA.name}", got "${createdPrimaryStudent.className}"`
      );
      assert(
        createdPrimaryStudent.semester === classSecA.semester,
        `semester must be derived from ClassSection: expected ${classSecA.semester}, got ${createdPrimaryStudent.semester}`
      );
      assert(
        createdPrimaryStudent.section === classSecA.section,
        `section must be derived from ClassSection: expected "${classSecA.section}", got "${createdPrimaryStudent.section}"`
      );

      // Verify populated detail endpoint synchronization
      const resPop = await fetch(`${baseUrl}/api/students/${createdPrimaryStudent._id}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert(resPop.status === 200, "Admin can retrieve populated student detail");
      const popData = await resPop.json();
      assert(popData.classSectionId && popData.classSectionId.name === classSecA.name, "ClassSection populates correctly");
      assert(popData.academicSessionId && popData.academicSessionId.name === activeSession.name, "AcademicSession populates correctly");

      console.log("  ✓ Synchronized className, semester, and section derived from ClassSection verified.");
    }

    // -------------------------------------------------------------
    // SCENARIO 3: Active Academic Session & Class-Section Validation
    // -------------------------------------------------------------
    console.log("▶ [3/13] Testing Inactive, Archived, and Non-Existent Reference Rejections...");
    {
      const fakeId = new mongoose.Types.ObjectId();

      // 3A: Non-existent classSectionId -> 404
      const resFakeClass = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: "NonExistent Class Student",
          rollNo: "TEST-NONEXIST-CLASS",
          academicSessionId: activeSession._id,
          classSectionId: fakeId,
        }),
      });
      assert(resFakeClass.status === 404, `Expected 404 for non-existent class, got ${resFakeClass.status}`);

      // 3B: Non-existent academicSessionId -> 404
      const resFakeSession = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: "NonExistent Session Student",
          rollNo: "TEST-NONEXIST-SESS",
          academicSessionId: fakeId,
          classSectionId: classSecA._id,
        }),
      });
      assert(resFakeSession.status === 404, `Expected 404 for non-existent session, got ${resFakeSession.status}`);

      // 3C: Archived / Inactive Academic Session -> 400
      const resArchivedSess = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: "Archived Session Student",
          rollNo: "TEST-ARCHIVED-SESS",
          academicSessionId: archivedSession._id,
          classSectionId: classSecA._id,
        }),
      });
      assert(resArchivedSess.status === 400, `Expected 400 for archived session, got ${resArchivedSess.status}`);
      const errSess = await resArchivedSess.json();
      assert(errSess.message && errSess.message.includes("archived or inactive"), "Error message must state archived/inactive session");

      // 3D: Archived / Inactive Class Section -> 400
      const resArchivedClass = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: "Archived Class Student",
          rollNo: "TEST-ARCHIVED-CLASS",
          academicSessionId: activeSession._id,
          classSectionId: archivedClassSec._id,
        }),
      });
      assert(resArchivedClass.status === 400, `Expected 400 for archived class, got ${resArchivedClass.status}`);
      const errClass = await resArchivedClass.json();
      assert(errClass.message && errClass.message.includes("archived or inactive"), "Error message must state archived/inactive class");

      console.log("  ✓ Inactive, archived, and non-existent academic references strictly rejected (HTTP 400/404).");
    }

    // -------------------------------------------------------------
    // SCENARIO 4: Enrollment Rejection for Mismatched Session & Class
    // -------------------------------------------------------------
    console.log("▶ [4/13] Testing Rejection of Mismatched Session and ClassSection...");
    {
      const resMismatch = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: "Mismatch Student",
          rollNo: "TEST-MISMATCH-AUDIT",
          email: "mismatch_audit@example.com",
          academicSessionId: activeSession._id,
          classSectionId: otherClassSec._id, // Belongs to otherSession!
        }),
      });
      assert(resMismatch.status === 400, `Expected 400 for session-class mismatch, got ${resMismatch.status}`);
      const mismatchErr = await resMismatch.json();
      assert(
        mismatchErr.message && mismatchErr.message.includes("does not belong to Academic Session"),
        "Error message must specify relationship mismatch"
      );

      console.log("  ✓ Cross-session class mismatch strictly blocked with HTTP 400 Bad Request.");
    }

    // -------------------------------------------------------------
    // SCENARIO 5: Duplicate Roll Number Rejection (Create and Update)
    // -------------------------------------------------------------
    console.log("▶ [5/13] Testing Duplicate Roll Number Handling (Create & Update)...");
    {
      // 5A: Duplicate on Create (Case-Insensitive)
      const resDupCreate = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: "Duplicate Roll Candidate",
          rollNo: "test-audit-201", // lowercase of TEST-AUDIT-201
          academicSessionId: activeSession._id,
          classSectionId: classSecA._id,
        }),
      });
      assert(resDupCreate.status === 409, `Expected 409 Conflict for duplicate roll number, got ${resDupCreate.status}`);

      // 5B: Duplicate on Update
      // Create a second student with unique roll number
      const resTemp = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: "Temp Student for Update Test",
          rollNo: "TEST-AUDIT-TEMP-ROLL",
          academicSessionId: activeSession._id,
          classSectionId: classSecA._id,
        }),
      });
      assert(resTemp.status === 201);
      const tempData = await resTemp.json();
      createdStudentIds.push(tempData.student._id);

      // Attempt to update temp student's roll number to existing student's roll number
      const resDupUpdate = await fetch(`${baseUrl}/api/students/${tempData.student._id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          rollNo: "test-audit-201", // existing!
        }),
      });
      assert(resDupUpdate.status === 409, `Expected 409 Conflict on updating to existing roll number, got ${resDupUpdate.status}`);

      console.log("  ✓ Duplicate roll numbers strictly rejected on creation and modification with HTTP 409 Conflict.");
    }

    // -------------------------------------------------------------
    // SCENARIO 6: Legacy Compatibility & Fallback Preservation
    // -------------------------------------------------------------
    console.log("▶ [6/13] Testing Legacy Compatibility & Fallback Preservation...");
    {
      // 6A: Enroll student using plain className without academic references
      const resLegacy = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: "Legacy Test Student",
          rollNo: "TEST-LEGACY-AUDIT-99",
          className: "Class-Legacy-Old",
          email: "legacy_audit@example.com",
        }),
      });
      assert(resLegacy.status === 201, `Expected 201 for legacy fallback, got ${resLegacy.status}`);
      const legData = await resLegacy.json();
      assert(legData.student.className === "Class-Legacy-Old", "Legacy className preserved");
      assert(legData.student.classSectionId === null, "Legacy classSectionId must be null");
      assert(legData.student.academicSessionId === null, "Legacy academicSessionId must be null");
      createdLegacyStudent = legData.student;
      createdStudentIds.push(legData.student._id);

      // 6B: Verify pre-existing institutional legacy students remain untouched
      const live1 = await Student.findOne({ rollNo: "101" });
      const live2 = await Student.findOne({ rollNo: "102" });
      assert(live1 && live1.name === "Rahul Sharma", "Rahul Sharma intact");
      assert(live2 && live2.name === "Rahul Verma", "Rahul Verma intact");

      console.log("  ✓ Legacy students without academic references created & historical records 100% preserved.");
    }

    // -------------------------------------------------------------
    // SCENARIO 7: Admin Full Student Directory Access
    // -------------------------------------------------------------
    console.log("▶ [7/13] Testing Admin Full Student Directory Access Across All Classes & Sessions...");
    {
      // Create student in otherClassSec (otherSession)
      const resOther = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: "Other Session Student",
          rollNo: "TEST-OTHER-AUDIT-02",
          email: "other_audit@example.com",
          academicSessionId: otherSession._id,
          classSectionId: otherClassSec._id,
        }),
      });
      assert(resOther.status === 201);
      const otherData = await resOther.json();
      createdOtherStudent = otherData.student;
      createdStudentIds.push(otherData.student._id);

      // Admin calls GET /api/students (no filter) -> must see ALL students
      const resAdminAll = await fetch(`${baseUrl}/api/students`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert(resAdminAll.status === 200, `Expected 200 for Admin GET /api/students, got ${resAdminAll.status}`);
      const allStudents = await resAdminAll.json();
      assert(Array.isArray(allStudents), "Must return array of students");

      const hasPrimary = allStudents.some((s) => s._id.toString() === createdPrimaryStudent._id.toString());
      const hasOther = allStudents.some((s) => s._id.toString() === createdOtherStudent._id.toString());
      const hasLegacy = allStudents.some((s) => s._id.toString() === createdLegacyStudent._id.toString());
      const hasLive1 = allStudents.some((s) => s.rollNo === "101");
      const hasLive2 = allStudents.some((s) => s.rollNo === "102");

      assert(hasPrimary, "Admin must see student in ClassSecA");
      assert(hasOther, "Admin must see student in OtherClassSec");
      assert(hasLegacy, "Admin must see legacy student");
      assert(hasLive1 && hasLive2, "Admin must see institutional students 101 and 102");

      // Admin filtering by academicSessionId
      const resAdminFilterSess = await fetch(`${baseUrl}/api/students?academicSessionId=${otherSession._id}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert(resAdminFilterSess.status === 200);
      const filteredBySess = await resAdminFilterSess.json();
      assert(filteredBySess.every((s) => s.academicSessionId?._id?.toString() === otherSession._id.toString() || s.academicSessionId?.toString() === otherSession._id.toString()), "All returned students must match session filter");

      console.log("  ✓ Admin retrieves institution-wide student directory and can filter by session/class.");
    }

    // -------------------------------------------------------------
    // SCENARIO 8: Teacher Access Scoped Only to Assigned Classes
    // -------------------------------------------------------------
    console.log("▶ [8/13] Testing Teacher Access Scoped Exclusively to Assigned Classes...");
    {
      // Bhawna is assigned to B.Tech CSE - Sec A only
      const resBhawna = await fetch(`${baseUrl}/api/students`, {
        headers: { Authorization: `Bearer ${assignedTeacherToken}` },
      });
      assert(resBhawna.status === 200);
      const bhawnaStudents = await resBhawna.json();

      // Bhawna sees primary student in classSecA
      const hasPrimary = bhawnaStudents.some(
        (s) => s._id.toString() === createdPrimaryStudent._id.toString()
      );
      assert(hasPrimary, "Assigned teacher must see students in assigned classSecA");

      // Bhawna DOES NOT see otherClassSec student
      const hasOther = bhawnaStudents.some(
        (s) => s._id.toString() === createdOtherStudent._id.toString()
      );
      assert(!hasOther, "Assigned teacher must NOT see students in unassigned class");

      // Bhawna DOES NOT see legacy student with null classSectionId
      const hasLegacy = bhawnaStudents.some(
        (s) => s._id.toString() === createdLegacyStudent._id.toString()
      );
      assert(!hasLegacy, "Assigned teacher must NOT see unassigned/legacy students");

      console.log("  ✓ Teacher access strictly isolated to assigned class sections.");
    }

    // -------------------------------------------------------------
    // SCENARIO 9: Teacher with Zero Assignments Receiving Empty Array
    // -------------------------------------------------------------
    console.log("▶ [9/13] Testing Teacher with Zero Assignments Receiving Empty Array...");
    {
      const resAmit = await fetch(`${baseUrl}/api/students`, {
        headers: { Authorization: `Bearer ${unassignedTeacherToken}` },
      });
      assert(resAmit.status === 200, `Expected 200 for unassigned teacher, got ${resAmit.status}`);
      const amitStudents = await resAmit.json();
      assert(Array.isArray(amitStudents), "Response must be an array");
      assert(amitStudents.length === 0, `Unassigned teacher must receive empty roster, got ${amitStudents.length}`);

      console.log("  ✓ Teacher with zero assignments successfully receives empty list (HTTP 200).");
    }

    // -------------------------------------------------------------
    // SCENARIO 10: Teacher IDOR Guard on Query Parameters (HTTP 403)
    // -------------------------------------------------------------
    console.log("▶ [10/13] Testing Teacher IDOR Guard on Unassigned Class Query Parameter...");
    {
      // Teacher queries assigned class -> HTTP 200
      const resAllowed = await fetch(
        `${baseUrl}/api/students?classSectionId=${classSecA._id}`,
        { headers: { Authorization: `Bearer ${assignedTeacherToken}` } }
      );
      assert(resAllowed.status === 200, `Expected 200 for assigned class query, got ${resAllowed.status}`);

      // Teacher queries unassigned class -> HTTP 403 Forbidden!
      const resForbidden = await fetch(
        `${baseUrl}/api/students?classSectionId=${otherClassSec._id}`,
        { headers: { Authorization: `Bearer ${assignedTeacherToken}` } }
      );
      assert(
        resForbidden.status === 403,
        `Expected 403 Forbidden when teacher queries unassigned class, got ${resForbidden.status}`
      );
      const idorErr = await resForbidden.json();
      assert(
        idorErr.message && idorErr.message.includes("You are not assigned to teach this class section"),
        "IDOR error message must indicate lack of class assignment"
      );

      console.log("  ✓ Teacher IDOR attempt on unassigned class strictly rejected with HTTP 403 Forbidden.");
    }

    // -------------------------------------------------------------
    // SCENARIO 11: Student Detail Scoping & Self-Profile (/profile/me)
    // -------------------------------------------------------------
    console.log("▶ [11/13] Testing Student Detail Scoping & Self-Profile Retrieval...");
    {
      // 11A: Admin can retrieve any student detail
      const resAdminDetail = await fetch(`${baseUrl}/api/students/${createdOtherStudent._id}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert(resAdminDetail.status === 200, `Admin can view any student detail, got ${resAdminDetail.status}`);

      // 11B: Assigned Teacher can retrieve student in their class
      const resTeacherAssigned = await fetch(`${baseUrl}/api/students/${createdPrimaryStudent._id}`, {
        headers: { Authorization: `Bearer ${assignedTeacherToken}` },
      });
      assert(resTeacherAssigned.status === 200, `Assigned teacher can view student detail, got ${resTeacherAssigned.status}`);

      // 11C: Teacher CANNOT retrieve student in unassigned class
      const resTeacherUnassigned = await fetch(`${baseUrl}/api/students/${createdOtherStudent._id}`, {
        headers: { Authorization: `Bearer ${assignedTeacherToken}` },
      });
      assert(resTeacherUnassigned.status === 403, `Teacher must be denied student in unassigned class, got ${resTeacherUnassigned.status}`);

      // 11D: Teacher CANNOT retrieve legacy student (no class assigned)
      const resTeacherLegacy = await fetch(`${baseUrl}/api/students/${createdLegacyStudent._id}`, {
        headers: { Authorization: `Bearer ${assignedTeacherToken}` },
      });
      assert(resTeacherLegacy.status === 403, `Teacher must be denied legacy student with no class, got ${resTeacherLegacy.status}`);

      // 11E: Student views OWN detail on GET /api/students/:id -> HTTP 200
      const resStudentSelf = await fetch(`${baseUrl}/api/students/${liveStudent1._id}`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert(resStudentSelf.status === 200, `Student must be allowed to view own record, got ${resStudentSelf.status}`);
      const selfData = await resStudentSelf.json();
      assert(selfData.email.toLowerCase() === liveStudent1.email.toLowerCase(), "Self record email matches");

      // 11F: Student views PEER detail on GET /api/students/:id -> HTTP 403
      const resStudentPeer = await fetch(`${baseUrl}/api/students/${liveStudent2._id}`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert(resStudentPeer.status === 403, `Student must be denied viewing peer record, got ${resStudentPeer.status}`);

      // 11G: Student self-profile endpoint GET /api/students/profile/me -> HTTP 200
      const resProfileMe = await fetch(`${baseUrl}/api/students/profile/me`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert(resProfileMe.status === 200, `Student profile/me should return HTTP 200, got ${resProfileMe.status}`);
      const meData = await resProfileMe.json();
      assert(meData.rollNo === liveStudent1.rollNo, "Profile/me rollNo matches authenticated student");

      console.log("  ✓ Student detail strictly scoped: Admin (all), Teacher (assigned), Student (self only, peer denied, /profile/me 200).");
    }

    // -------------------------------------------------------------
    // SCENARIO 12: Admin-Only Create, Update, Delete RBAC Boundaries
    // -------------------------------------------------------------
    console.log("▶ [12/13] Testing Administrative RBAC Boundaries (Teacher & Student Denials)...");
    {
      const targetId = createdPrimaryStudent._id;

      // 12A: Teacher attempts to create student -> HTTP 403
      const resTeacherCreate = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${assignedTeacherToken}`,
        },
        body: JSON.stringify({
          name: "Teacher Created Student",
          rollNo: "TEACHER-HACK-01",
          className: "Class-Hack",
        }),
      });
      assert(resTeacherCreate.status === 403, `Teacher must be denied POST /api/students/add (got ${resTeacherCreate.status})`);

      // 12B: Student attempts to create student -> HTTP 403
      const resStudentCreate = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({
          name: "Student Created Student",
          rollNo: "STUDENT-HACK-01",
          className: "Class-Hack",
        }),
      });
      assert(resStudentCreate.status === 403, `Student must be denied POST /api/students/add (got ${resStudentCreate.status})`);

      // 12C: Teacher attempts to update student -> HTTP 403
      const resTeacherUpdate = await fetch(`${baseUrl}/api/students/${targetId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${assignedTeacherToken}`,
        },
        body: JSON.stringify({ name: "Hacked by Teacher" }),
      });
      assert(resTeacherUpdate.status === 403, `Teacher must be denied PUT /api/students/:id (got ${resTeacherUpdate.status})`);

      // 12D: Student attempts to update student -> HTTP 403
      const resStudentUpdate = await fetch(`${baseUrl}/api/students/${targetId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({ name: "Hacked by Student" }),
      });
      assert(resStudentUpdate.status === 403, `Student must be denied PUT /api/students/:id (got ${resStudentUpdate.status})`);

      // 12E: Teacher attempts to delete student -> HTTP 403
      const resTeacherDelete = await fetch(`${baseUrl}/api/students/${targetId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${assignedTeacherToken}` },
      });
      assert(resTeacherDelete.status === 403, `Teacher must be denied DELETE /api/students/:id (got ${resTeacherDelete.status})`);

      // 12F: Student attempts to delete student -> HTTP 403
      const resStudentDelete = await fetch(`${baseUrl}/api/students/${targetId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert(resStudentDelete.status === 403, `Student must be denied DELETE /api/students/:id (got ${resStudentDelete.status})`);

      // 12G: Admin successfully updates student
      const resAdminUpdate = await fetch(`${baseUrl}/api/students/${targetId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: "Aakash Gupta (Audited & Updated)",
        }),
      });
      assert(resAdminUpdate.status === 200, `Admin update should succeed, got ${resAdminUpdate.status}`);
      const updData = await resAdminUpdate.json();
      assert(updData.student.name === "Aakash Gupta (Audited & Updated)", "Admin update applied correctly");

      console.log("  ✓ Student creation, modification, and deletion strictly restricted to Administrators (HTTP 403).");
    }

    // -------------------------------------------------------------
    // SCENARIO 13: Invalid ObjectId Format Handling (HTTP 400)
    // -------------------------------------------------------------
    console.log("▶ [13/13] Testing Malformed ObjectId Format Handling Across Endpoints...");
    {
      const badId = "not-a-valid-objectid";

      // 13A: Bad academicSessionId on POST /api/students/add
      const resBadSess = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: "Bad Session ID",
          rollNo: "BAD-SESS-01",
          academicSessionId: badId,
          classSectionId: classSecA._id,
        }),
      });
      assert(resBadSess.status === 400, `Expected 400 for bad academicSessionId, got ${resBadSess.status}`);

      // 13B: Bad classSectionId on POST /api/students/add
      const resBadClass = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: "Bad Class ID",
          rollNo: "BAD-CLASS-01",
          academicSessionId: activeSession._id,
          classSectionId: badId,
        }),
      });
      assert(resBadClass.status === 400, `Expected 400 for bad classSectionId, got ${resBadClass.status}`);

      // 13C: Bad student ID on GET /api/students/:id
      const resBadGet = await fetch(`${baseUrl}/api/students/${badId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert(resBadGet.status === 400, `Expected 400 for bad student ID on GET, got ${resBadGet.status}`);

      // 13D: Bad student ID on PUT /api/students/:id
      const resBadPut = await fetch(`${baseUrl}/api/students/${badId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ name: "Fail Update" }),
      });
      assert(resBadPut.status === 400, `Expected 400 for bad student ID on PUT, got ${resBadPut.status}`);

      // 13E: Bad student ID on DELETE /api/students/:id
      const resBadDel = await fetch(`${baseUrl}/api/students/${badId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert(resBadDel.status === 400, `Expected 400 for bad student ID on DELETE, got ${resBadDel.status}`);

      // 13F: Bad query parameter on GET /api/students?classSectionId=...
      const resBadQueryClass = await fetch(`${baseUrl}/api/students?classSectionId=${badId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert(resBadQueryClass.status === 400, `Expected 400 for bad classSectionId query param, got ${resBadQueryClass.status}`);

      // 13G: Bad query parameter on GET /api/students?academicSessionId=...
      const resBadQuerySess = await fetch(`${baseUrl}/api/students?academicSessionId=${badId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert(resBadQuerySess.status === 400, `Expected 400 for bad academicSessionId query param, got ${resBadQuerySess.status}`);

      console.log("  ✓ Malformed ObjectIds rejected cleanly with HTTP 400 across all routes and query parameters.");
    }

    console.log("\n==================================================================");
    console.log(`🎉 ALL 13 PHASE 2E STEP 1 TEST SCENARIOS (${totalAssertions} ASSERTIONS) PASSED!`);
    console.log("==================================================================\n");
  } finally {
    // -------------------------------------------------------------
    // TEARDOWN & DATABASE STATE PRESERVATION
    // -------------------------------------------------------------
    console.log("🧹 Cleaning up Phase 2E Step 1 test artifacts...");
    try {
      if (createdStudentIds.length > 0) {
        await Student.deleteMany({ _id: { $in: createdStudentIds } });
      }
      if (createdClassIds.length > 0) {
        await ClassSection.deleteMany({ _id: { $in: createdClassIds } });
      }
      if (createdSessionIds.length > 0) {
        await AcademicSession.deleteMany({ _id: { $in: createdSessionIds } });
      }

      // Restore active session isCurrent state if disturbed
      await AcademicSession.updateOne(
        { name: "2026-2027" },
        { $set: { isCurrent: true, status: "Active" } }
      );
    } catch (cleanErr) {
      console.error("Cleanup error:", cleanErr);
    }

    // Post-test live verification
    const finalUsers = await User.countDocuments();
    const finalStudents = await Student.countDocuments();
    const finalAttendances = await Attendance.countDocuments();
    const finalLegacy = await Attendance.countDocuments({ isLegacy: true });

    assert(finalUsers === 4, `Expected 4 users, found ${finalUsers}`);
    assert(finalStudents === 2, `Expected 2 students, found ${finalStudents}`);
    assert(finalAttendances === 8, `Expected 8 attendance records, found ${finalAttendances}`);
    assert(finalLegacy === 8, `Expected 8 legacy records, found ${finalLegacy}`);

    console.log("✓ Post-test database state verified: 4 users, 2 students, 8 legacy attendances preserved.");

    if (server) server.close();
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  }
}

runTests().catch(async (err) => {
  console.error("\n❌ PHASE 2E STEP 1 TEST FAILED:", err);
  if (server) server.close();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  process.exit(1);
});
