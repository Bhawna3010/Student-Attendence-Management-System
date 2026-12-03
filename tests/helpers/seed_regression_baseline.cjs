/**
 * Regression Baseline Seeder (isolated test database ONLY)
 * File: tests/helpers/seed_regression_baseline.cjs
 *
 * The regression suites were originally written against a hand-built
 * database. This script recreates that baseline from scratch so every
 * suite can run on any machine:
 *
 *   users (4)        bhawna@gmail.com (admin), bhawna@geetauniversity.edu.in,
 *                    amit@example.com, amitshah@example.com (teachers)
 *                    -> all with password "password123"
 *   students (2)     Rahul Sharma (101), Rahul Verma (102) in B.Tech CSE - Sec A
 *   attendances (8)  legacy daily records (isLegacy: true), 4 per student
 *   academic         session 2026-2027, dept CSE, class "B.Tech CSE - Sec A",
 *                    subjects CS101 + CS102, 7 period slots,
 *                    1 teacher assignment (Bhawna -> CS101), 1 timetable slot
 *
 * It DROPS the target database first, so it is guarded to run only
 * against 'student_attendance_test' (see testGuard.cjs).
 *
 * Usage: node -r ./tests/helpers/testEnv.cjs tests/helpers/seed_regression_baseline.cjs
 *   (or require() it and call seedRegressionBaseline() with mongoose connected)
 */
const path = require("node:path");
const testGuard = require(path.resolve(__dirname, "./testGuard.cjs"));
const backend = (...p) => path.resolve(__dirname, "../../backend", ...p);
const mongoose = require(backend("node_modules/mongoose"));
const bcrypt = require(backend("node_modules/bcryptjs"));

const TEST_PASSWORD = "password123";

async function seedRegressionBaseline() {
  testGuard.enforceTestEnvironment(mongoose);
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== testGuard.REQUIRED_TEST_DB_NAME) {
    throw new Error("Refusing to seed: not connected to the isolated test database.");
  }

  await db.dropDatabase();

  const User = require(backend("models/User.js"));
  const Student = require(backend("models/Student.js"));
  const Attendance = require(backend("models/Attendance.js"));
  const AcademicSession = require(backend("models/AcademicSession.js"));
  const Department = require(backend("models/Department.js"));
  const ClassSection = require(backend("models/ClassSection.js"));
  const Subject = require(backend("models/Subject.js"));
  const PeriodSlot = require(backend("models/PeriodSlot.js"));
  const TeacherAssignment = require(backend("models/TeacherAssignment.js"));
  const TimetableSlot = require(backend("models/TimetableSlot.js"));
  const AuditLog = require(backend("models/AuditLog.js"));
  const AuditMetadata = require(backend("models/AuditMetadata.js"));

  // Recreate every index (unique constraints are part of what the suites test)
  for (const m of [User, Student, Attendance, AcademicSession, Department, ClassSection,
    Subject, PeriodSlot, TeacherAssignment, TimetableSlot, AuditLog, AuditMetadata]) {
    await m.createCollection().catch(() => {});
    await m.syncIndexes();
  }

  const hash = await bcrypt.hash(TEST_PASSWORD, 10);
  const [admin, amit] = await User.create([
    { name: "Bhawna Admin", email: "bhawna@gmail.com", password: hash, role: "admin", isApproved: true },
    { name: "Amit Sharma", email: "amit@example.com", password: hash, role: "teacher", isApproved: true },
    { name: "Amit shah", email: "amitshah@example.com", password: hash, role: "teacher", isApproved: true },
  ]);
  // Legacy teacher account was created before emails were lowercased; keep its
  // original mixed case (inserted raw) so case-insensitive login stays covered.
  const now = new Date();
  const { insertedId: bhawnaId } = await User.collection.insertOne({
    name: "Bhawna", email: "Bhawna@geetauniversity.edu.in", password: hash, role: "teacher",
    isApproved: true, createdAt: now, updatedAt: now,
  });
  const bhawna = await User.findById(bhawnaId);

  const oid = (h) => new mongoose.Types.ObjectId(h);
  const session = await AcademicSession.create({
    _id: oid("6af329982f4e8b1e5f74d2a6"), name: "2026-2027", startDate: new Date("2026-08-01"), endDate: new Date("2027-05-31"),
    isCurrent: true, status: "Active",
  });
  const dept = await Department.create({ _id: oid("6af329982f4e8b1e5f74d2a7"), name: "Computer Science and Engineering", code: "CSE", status: "Active" });
  const classSec = await ClassSection.create({
    _id: oid("6af329982f4e8b1e5f74d2a8"), academicSessionId: session._id, departmentId: dept._id, degree: "B.Tech", year: 1,
    semester: 1, section: "A", name: "B.Tech CSE - Sec A", status: "Active",
  });
  const [cs101] = await Subject.create([
    { name: "Programming in C", code: "CS101", departmentId: dept._id, semester: 1, type: "Theory", status: "Active" },
    { name: "Data Structures", code: "CS102", departmentId: dept._id, semester: 1, type: "Theory", status: "Active" },
  ]);

  const slots = [
    [1, "Period 1", "09:00", "09:50"], [2, "Period 2", "09:50", "10:40"],
    [3, "Period 3", "10:50", "11:40"], [4, "Period 4", "11:40", "12:30"],
    [5, "Period 5", "13:20", "14:10"], [6, "Period 6", "14:10", "15:00"],
    [7, "Period 7", "15:10", "16:00"],
  ];
  await PeriodSlot.create(slots.map(([periodNumber, name, startTime, endTime]) => ({
    periodNumber, name, startTime, endTime, status: "Active",
  })));

  await TeacherAssignment.create({
    teacherId: bhawna._id, classSectionId: classSec._id, subjectId: cs101._id,
    academicSessionId: session._id, isPrimary: true, status: "Active",
  });
  await TimetableSlot.create({
    academicSessionId: session._id, classSectionId: classSec._id, subjectId: cs101._id,
    teacherId: bhawna._id, dayOfWeek: "Monday", periodNumber: 1, roomNo: "Main Hall", status: "Active",
  });

  const studentDefaults = {
    className: "B.Tech CSE", classSectionId: classSec._id, academicSessionId: session._id,
    semester: 1, section: "A", status: "Active",
  };
  const [rahulS, rahulV] = await Student.create([
    { name: "Rahul Sharma", rollNo: "101", email: "rahul@gmail.com", ...studentDefaults },
    { name: "Rahul Verma", rollNo: "102", email: "rahulverma@gmail.com", ...studentDefaults },
  ]);

  const legacyDates = ["2026-08-24", "2026-08-25", "2026-08-26", "2026-08-27"];
  const legacy = [];
  for (const s of [rahulS, rahulV]) {
    legacyDates.forEach((date, i) => {
      legacy.push({ studentId: s._id, date, status: i === 2 ? "Absent" : "Present", isLegacy: true, markedBy: admin._id });
    });
  }
  await Attendance.create(legacy);

  // Four historical "orphan" academic records that suites assert stay untouched
  await AcademicSession.create({ _id: oid("6af700f7d9e2338691fb01d6"), name: "Session-Updated-1794572531872",
    startDate: new Date("2027-08-01"), endDate: new Date("2028-05-31"), isCurrent: false, status: "Archived" });
  await Department.create({ _id: oid("6af700f9d9e2338691fb01d7"), name: "Department of Advanced Robotics 1794572531872",
    code: "DEPT1872", status: "Inactive" });
  await ClassSection.create({ _id: oid("6af700fad9e2338691fb01d8"), academicSessionId: session._id, departmentId: dept._id,
    degree: "B.Tech", year: 3, semester: 5, section: "Z", name: "B.Tech AI-1794572531872 - Sec Z", status: "Archived" });
  await Subject.create({ _id: oid("6af700fbd9e2338691fb01d9"), name: "Neural Networks 1794572531872", code: "CS1872",
    departmentId: dept._id, semester: 5, status: "Active" });

  return { admin, bhawna, amit, session, dept, classSec };
}

module.exports = { seedRegressionBaseline, TEST_PASSWORD };

if (require.main === module) {
  (async () => {
    const { verifiedTestDb } = testGuard.enforceTestEnvironment();
    await mongoose.connect(process.env.TEST_MONGO_URI);
    await seedRegressionBaseline();
    console.log(`Regression baseline seeded into '${verifiedTestDb}'.`);
    await mongoose.disconnect();
  })().catch(async (err) => {
    console.error("Baseline seeding failed:", err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
}
