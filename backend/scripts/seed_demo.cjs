/**
 * Demo Data Seeder
 * File: backend/scripts/seed_demo.cjs
 *
 * WIPES the database in MONGO_URI (backend/.env) and fills it with a complete,
 * realistic demo dataset so every screen of the app has something to show:
 *
 *   - 1 admin, 10 teachers (+1 pending), 200 students (each student has a login)
 *   - Academic session 2026-2027, 2 departments, 5 class sections (40 students each),
 *     7 subjects, 7 period slots (incl. lunch break)
 *   - Teacher assignments + a full Mon–Fri timetable for every class
 *   - Period-wise attendance since the start of term (some students below 75%)
 *   - A few audit-log entries, written through the real audit pipeline
 *
 * Safety: refuses to run unless MONGO_URI points at this machine
 * (localhost / 127.0.0.1), or you pass --force.
 *
 * Usage:  npm run seed:demo
 *         node scripts/seed_demo.cjs --force --if-empty   (hosted DB: seeds only when it has no students)
 */
require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const User = require("../models/User");
const Student = require("../models/Student");
const Attendance = require("../models/Attendance");
const AcademicSession = require("../models/AcademicSession");
const Department = require("../models/Department");
const ClassSection = require("../models/ClassSection");
const Subject = require("../models/Subject");
const PeriodSlot = require("../models/PeriodSlot");
const TeacherAssignment = require("../models/TeacherAssignment");
const TimetableSlot = require("../models/TimetableSlot");
const AuditLog = require("../models/AuditLog");
const AuditMetadata = require("../models/AuditMetadata");
const { logBestEffortAuditEvent } = require("../utils/auditLogger");

const PASSWORDS = { admin: "Admin@123", teacher: "Teacher@123", student: "Student@123", parent: "Parent@123" };

// Deterministic pseudo-random generator so every seed looks the same
let rngState = 20261203;
function rand() {
  rngState = (rngState * 1103515245 + 12345) % 2147483648;
  return rngState / 2147483648;
}

// Local calendar date (YYYY-MM-DD). toISOString() would shift dates by the UTC offset.
function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

async function main() {
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error("MONGO_URI is missing in backend/.env");
  const isLocal = /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(uri);
  if (!isLocal && !process.argv.includes("--force")) {
    throw new Error("MONGO_URI is not a local database. This script wipes the database, so it only runs locally (use --force to override).");
  }

  await mongoose.connect(uri);
  if (process.argv.includes("--if-empty")) {
    const existing = await mongoose.connection.db.collection("students").countDocuments().catch(() => 0);
    if (existing > 0) {
      console.log(`Database already has ${existing} students; demo seeding skipped (--if-empty).`);
      await mongoose.disconnect();
      return;
    }
  }
  const dbName = mongoose.connection.db.databaseName;
  console.log(`Connected to '${dbName}'. Wiping and seeding demo data...`);
  await mongoose.connection.db.dropDatabase();

  const models = [User, Student, Attendance, AcademicSession, Department, ClassSection, Subject,
    PeriodSlot, TeacherAssignment, TimetableSlot, AuditLog, AuditMetadata];
  for (const m of models) {
    await m.createCollection().catch(() => {});
    await m.syncIndexes();
  }

  // ---------- Users ----------
  const [adminHash, teacherHash, studentHash] = await Promise.all([
    bcrypt.hash(PASSWORDS.admin, 10),
    bcrypt.hash(PASSWORDS.teacher, 10),
    bcrypt.hash(PASSWORDS.student, 10),
  ]);

  const admin = await User.create({ name: "Campus Administrator", email: "admin@demo.com", password: adminHash, role: "admin" });
  const teachers = await User.create([
    { name: "Dr. Neha Gupta", email: "neha@demo.com", password: teacherHash, role: "teacher" },
    { name: "Prof. Arjun Mehta", email: "arjun@demo.com", password: teacherHash, role: "teacher" },
    { name: "Dr. Kavita Rao", email: "kavita@demo.com", password: teacherHash, role: "teacher" },
    { name: "Prof. Sanjay Verma", email: "sanjay@demo.com", password: teacherHash, role: "teacher" },
    { name: "Dr. Pradeep Nair", email: "pradeep@demo.com", password: teacherHash, role: "teacher" },
    { name: "Prof. Leena Joseph", email: "leena@demo.com", password: teacherHash, role: "teacher" },
    { name: "Dr. Farhan Ali", email: "farhan@demo.com", password: teacherHash, role: "teacher" },
    { name: "Prof. Meenakshi Iyer", email: "meenakshi@demo.com", password: teacherHash, role: "teacher" },
    { name: "Dr. Vikram Singh", email: "vikram@demo.com", password: teacherHash, role: "teacher" },
    { name: "Prof. Anjali Rao", email: "anjali@demo.com", password: teacherHash, role: "teacher" },
  ]);
  // One teacher who registered publicly and is waiting for approval (shows in Users page)
  await User.create({ name: "Rohit Kapoor", email: "rohit@demo.com", password: teacherHash, role: "teacher", isApproved: false });
  const [neha, arjun, kavita, sanjay, pradeep, leena, farhan, meenakshi, vikram, anjali] = teachers;

  // ---------- Academic structure ----------
  const session = await AcademicSession.create({
    name: "2026-2027", startDate: new Date("2026-08-01"), endDate: new Date("2027-05-31"), isCurrent: true, status: "Active",
  });
  await AcademicSession.create({
    name: "2025-2026", startDate: new Date("2025-08-01"), endDate: new Date("2026-05-31"), isCurrent: false, status: "Archived",
  });

  const cse = await Department.create({ name: "Computer Science and Engineering", code: "CSE", description: "School of Computing" });
  const ece = await Department.create({ name: "Electronics and Communication Engineering", code: "ECE", description: "School of Electronics" });

  const classA = await ClassSection.create({ academicSessionId: session._id, departmentId: cse._id, degree: "B.Tech", year: 2, semester: 3, section: "A", name: "B.Tech CSE - Sem 3 - Sec A", capacity: 60 });
  const classB = await ClassSection.create({ academicSessionId: session._id, departmentId: cse._id, degree: "B.Tech", year: 2, semester: 3, section: "B", name: "B.Tech CSE - Sem 3 - Sec B", capacity: 60 });
  const classE = await ClassSection.create({ academicSessionId: session._id, departmentId: ece._id, degree: "B.Tech", year: 2, semester: 3, section: "A", name: "B.Tech ECE - Sem 3 - Sec A", capacity: 60 });
  const classC = await ClassSection.create({ academicSessionId: session._id, departmentId: cse._id, degree: "B.Tech", year: 2, semester: 3, section: "C", name: "B.Tech CSE - Sem 3 - Sec C", capacity: 60 });
  const classF = await ClassSection.create({ academicSessionId: session._id, departmentId: ece._id, degree: "B.Tech", year: 2, semester: 3, section: "B", name: "B.Tech ECE - Sem 3 - Sec B", capacity: 60 });

  const [dsa, dbms, os, maths] = await Subject.create([
    { name: "Data Structures & Algorithms", code: "CS201", departmentId: cse._id, semester: 3, type: "Theory", credits: 4, weeklyLectures: 4 },
    { name: "Database Management Systems", code: "CS202", departmentId: cse._id, semester: 3, type: "Theory", credits: 4, weeklyLectures: 3 },
    { name: "Operating Systems", code: "CS203", departmentId: cse._id, semester: 3, type: "Theory", credits: 3, weeklyLectures: 3 },
    { name: "Discrete Mathematics", code: "MA201", departmentId: cse._id, semester: 3, type: "Theory", credits: 3, weeklyLectures: 3 },
  ]);
  const [dsaLab] = await Subject.create([
    { name: "DSA Lab", code: "CS251", departmentId: cse._id, semester: 3, type: "Lab", credits: 2, weeklyLectures: 1 },
  ]);
  const [signals, digital] = await Subject.create([
    { name: "Signals and Systems", code: "EC201", departmentId: ece._id, semester: 3, type: "Theory", credits: 4, weeklyLectures: 4 },
    { name: "Digital Electronics", code: "EC202", departmentId: ece._id, semester: 3, type: "Theory", credits: 4, weeklyLectures: 4 },
  ]);

  await PeriodSlot.create([
    { periodNumber: 1, name: "Period 1", startTime: "09:00", endTime: "09:50" },
    { periodNumber: 2, name: "Period 2", startTime: "09:50", endTime: "10:40" },
    { periodNumber: 3, name: "Period 3", startTime: "10:50", endTime: "11:40" },
    { periodNumber: 4, name: "Lunch Break", startTime: "11:40", endTime: "12:30", isBreak: true },
    { periodNumber: 5, name: "Period 5", startTime: "12:30", endTime: "13:20" },
    { periodNumber: 6, name: "Period 6", startTime: "13:20", endTime: "14:10" },
    { periodNumber: 7, name: "Period 7", startTime: "14:20", endTime: "15:10" },
  ]);

  // ---------- Who teaches what ----------
  const plan = {
    [classA._id]: { cls: classA, subjects: { dsa: [dsa, neha], dbms: [dbms, arjun], os: [os, kavita], maths: [maths, sanjay], lab: [dsaLab, neha] } },
    [classB._id]: { cls: classB, subjects: { dsa: [dsa, arjun], dbms: [dbms, sanjay], os: [os, neha], maths: [maths, kavita], lab: [dsaLab, arjun] } },
    [classE._id]: { cls: classE, subjects: { sig: [signals, pradeep], dig: [digital, leena] } },
    [classC._id]: { cls: classC, subjects: { dsa: [dsa, farhan], dbms: [dbms, meenakshi], os: [os, vikram], maths: [maths, anjali], lab: [dsaLab, farhan] } },
    [classF._id]: { cls: classF, subjects: { sig: [signals, pradeep], dig: [digital, leena] } },
  };

  const assignments = [];
  for (const { cls, subjects } of Object.values(plan)) {
    for (const [subject, teacher] of Object.values(subjects)) {
      assignments.push({ teacherId: teacher._id, classSectionId: cls._id, subjectId: subject._id, academicSessionId: session._id });
    }
  }
  await TeacherAssignment.create(assignments);

  // Weekly timetable: [day, period, subjectKey, room]
  const weekA = [
    ["Monday", 1, "dsa"], ["Monday", 2, "dbms"], ["Monday", 3, "os"], ["Monday", 5, "maths"],
    ["Tuesday", 1, "maths"], ["Tuesday", 2, "dsa"], ["Tuesday", 3, "dbms"], ["Tuesday", 5, "lab"], ["Tuesday", 6, "lab"],
    ["Wednesday", 1, "os"], ["Wednesday", 2, "dsa"], ["Wednesday", 3, "maths"], ["Wednesday", 5, "dbms"],
    ["Thursday", 1, "dsa"], ["Thursday", 2, "os"], ["Thursday", 3, "maths"],
    ["Friday", 1, "dbms"], ["Friday", 2, "os"], ["Friday", 3, "dsa"],
  ];
  // Section B shifts periods so shared teachers never clash
  const shift = { 1: 5, 2: 6, 3: 7, 5: 1, 6: 2 };
  const weekB = weekA.map(([d, p, s]) => [d, shift[p], s]);
  const weekE = [
    ["Monday", 1, "sig"], ["Monday", 2, "dig"], ["Tuesday", 1, "dig"], ["Tuesday", 2, "sig"],
    ["Wednesday", 1, "sig"], ["Wednesday", 2, "dig"], ["Thursday", 5, "sig"], ["Thursday", 6, "dig"],
    ["Friday", 5, "sig"], ["Friday", 6, "dig"],
  ];
  // ECE Sec B uses the same shift so Pradeep and Leena never clash
  const weekF = weekE.map(([d, p, s]) => [d, shift[p], s]);
  const rooms = { [classA._id]: "Room 201", [classB._id]: "Room 202", [classE._id]: "Room 105", [classC._id]: "Room 203", [classF._id]: "Room 106" };
  // CSE Sec C has its lab at the same time as Sec A, so it uses the second lab
  const labRoom = { [classC._id]: "Computer Lab 2" };

  const timetable = [];
  for (const [clsId, week] of [[classA._id, weekA], [classB._id, weekB], [classE._id, weekE], [classC._id, weekA], [classF._id, weekF]]) {
    const { subjects } = plan[clsId];
    for (const [dayOfWeek, periodNumber, key] of week) {
      const [subject, teacher] = subjects[key];
      timetable.push({
        academicSessionId: session._id, classSectionId: clsId, subjectId: subject._id, teacherId: teacher._id,
        dayOfWeek, periodNumber, roomNo: key === "lab" ? labRoom[clsId] || "Computer Lab 1" : rooms[clsId],
      });
    }
  }
  await TimetableSlot.create(timetable);

  // ---------- Students ----------
  const names = [
    "Aarav Sharma", "Ananya Singh", "Rohan Patel", "Ishita Verma", "Kabir Khan", "Meera Nair", "Vivaan Joshi", "Diya Reddy",
    "Aditya Kumar", "Saanvi Iyer", "Arjun Das", "Priya Menon", "Karan Malhotra", "Sneha Pillai", "Rahul Bose", "Nisha Agarwal",
    "Yash Thakur", "Pooja Saxena", "Dev Chauhan", "Riya Kulkarni", "Harsh Gill", "Tanvi Desai", "Manav Sethi", "Kriti Bhatt",
  ];
  // Fill up to 200 students with generated (unique) names
  const FIRST = ["Aakash", "Bhavya", "Chirag", "Divya", "Eshan", "Fatima", "Gaurav", "Hina", "Ishaan", "Jahnvi", "Kunal", "Lavanya",
    "Mohit", "Neelam", "Omkar", "Pallavi", "Qasim", "Ritika", "Siddharth", "Trisha", "Uday", "Vaishnavi", "Waseem", "Yamini", "Zoya"];
  const LAST = ["Arora", "Banerjee", "Chopra", "Dubey", "Fernandes", "Ghosh", "Hegde", "Jain", "Kapoor", "Mishra", "Pandey", "Rana",
    "Shetty", "Tiwari", "Yadav"];
  const usedNames = new Set(names);
  for (let k = 0; names.length < 200; k++) {
    const nm = `${FIRST[k % FIRST.length]} ${LAST[(k * 7 + Math.floor(k / FIRST.length)) % LAST.length]}`;
    if (!usedNames.has(nm)) { usedNames.add(nm); names.push(nm); }
  }
  const classes = [classA, classB, classE, classC, classF];
  const studentUsers = await User.insertMany(
    names.map((name, i) => ({ name, email: `student${i + 1}@demo.com`, password: studentHash, role: "student" }))
  );
  const studentDocs = [];
  for (let i = 0; i < names.length; i++) {
    const cls = classes[Math.floor(i / 40)];
    const n = i + 1;
    const email = `student${n}@demo.com`;
    const user = studentUsers[i];
    const prefix = cls === classE || cls === classF ? "ECE" : "CSE";
    studentDocs.push({
      name: names[i], rollNo: `${prefix}23${String(n).padStart(3, "0")}`, email,
      className: cls.name, userId: user._id, classSectionId: cls._id, academicSessionId: session._id,
      semester: 3, section: cls.section,
    });
  }
  const students = await Student.insertMany(studentDocs);

  // Each student gets an attendance "habit"; every 4th student is a defaulter (< 75%)
  const presentRate = new Map(students.map((s, i) => [String(s._id), i % 4 === 3 ? 0.6 : 0.82 + rand() * 0.16]));

  // Some students improve over the term, some slip — gives the trend/prediction charts real shape
  const drift = new Map(students.map((s, i) => [String(s._id), i % 5 === 0 ? 0.14 : i % 5 === 1 ? -0.14 : 0]));

  // ---------- Period-wise attendance from the start of term until yesterday ----------
  const today = new Date();
  const start = new Date("2026-08-03T00:00:00"); // first Monday of the session
  if (start > today) start.setTime(today.getTime() - 35 * 86400000);
  const holidays = new Set(["2026-08-15", "2026-10-02", "2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13"]);
  const span = Math.max(1, today - start);
  const studentsByClass = new Map();
  for (const st of students) {
    const k = String(st.classSectionId);
    if (!studentsByClass.has(k)) studentsByClass.set(k, []);
    studentsByClass.get(k).push(st);
  }
  const attendance = [];
  for (let d = new Date(start); d < today; d.setDate(d.getDate() + 1)) {
    const dayName = DAYS[d.getDay()];
    const date = ymd(d);
    if (holidays.has(date)) continue;
    const progress = (d - start) / span; // 0 at term start → 1 today
    for (const slot of timetable.filter((t) => t.dayOfWeek === dayName)) {
      for (const s of studentsByClass.get(String(slot.classSectionId)) || []) {
        const r = rand();
        const base = presentRate.get(String(s._id)) + drift.get(String(s._id)) * (progress - 0.5);
        const rate = Math.min(0.99, Math.max(0.3, base));
        const status = r < rate ? (rand() < 0.08 ? "Late" : "Present") : (rand() < 0.15 ? "Excused" : "Absent");
        attendance.push({
          studentId: s._id, academicSessionId: session._id, classSectionId: slot.classSectionId,
          subjectId: slot.subjectId, periodNumber: slot.periodNumber, date, status,
          markedBy: slot.teacherId, remarks: status === "Late" ? "Arrived late" : "",
        });
      }
    }
  }
  await Attendance.insertMany(attendance, { ordered: false });

  // ---------- Feature demo data (backend/scripts/demo/*.cjs) ----------
  // Each file exports: async function (ctx) — see the ctx object below.
  const ctx = {
    mongoose, admin, teachers, pendingTeacherEmail: "rohit@demo.com",
    session, departments: { cse, ece }, classes: { classA, classB, classE, classC, classF },
    subjects: { dsa, dbms, os, maths, dsaLab, signals, digital },
    timetable: await TimetableSlot.find().lean(),
    students, // Student documents (each has userId -> its student User account)
    passwords: PASSWORDS, hashes: { adminHash, teacherHash, studentHash },
  };
  const demoDir = require("path").join(__dirname, "demo");
  if (require("fs").existsSync(demoDir)) {
    for (const file of require("fs").readdirSync(demoDir).filter((n) => n.endsWith(".cjs")).sort()) {
      const summary = await require(require("path").join(demoDir, file))(ctx);
      console.log(`   + ${file}: ${summary || "done"}`);
    }
  }

  // ---------- A few audit entries through the real hash-chained pipeline ----------
  if (process.env.AUDIT_HMAC_SECRET) {
    await logBestEffortAuditEvent({
      actorUserId: admin._id, actorRole: "system", action: "SYSTEM_DEMO_SEED", entityType: "System", entityId: null,
      metadata: { users: 2 + teachers.length + students.length, students: students.length, attendanceRecords: attendance.length },
    });
  }

  console.log("\n✅ Demo data ready:");
  console.log(`   ${students.length} students, ${teachers.length} teachers (+1 pending), ${timetable.length} timetable slots, ${attendance.length} attendance records`);
  console.log("\n   Logins:");
  console.log(`   Admin    admin@demo.com           ${PASSWORDS.admin}`);
  console.log(`   Teacher  neha@demo.com            ${PASSWORDS.teacher}   (also arjun@, kavita@, sanjay@, pradeep@, leena@, farhan@, meenakshi@, vikram@, anjali@demo.com)`);
  console.log(`   Student  student1@demo.com        ${PASSWORDS.student}   (student1..student200@demo.com)`);
  console.log("   Parent   parent1@demo.com         Parent@123    (also parent2@demo.com)");
  console.log("   Pending  rohit@demo.com (teacher awaiting admin approval)\n");
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error("Demo seeding failed:", err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
