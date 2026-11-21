/**
 * Idempotent Seed Script for Initial Institutional Curriculum
 * Creates standard Semester 1 subjects for Department CSE and assigns
 * teacher Bhawna to CS101 for B.Tech CSE - Sec A.
 */
try {
  require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {}

const path = require("path");
require(path.resolve(__dirname, "../node_modules/dotenv")).config({
  path: path.resolve(__dirname, "../.env"),
});
const mongoose = require(path.resolve(__dirname, "../node_modules/mongoose"));

const AcademicSession = require("../models/AcademicSession");
const Department = require("../models/Department");
const ClassSection = require("../models/ClassSection");
const Subject = require("../models/Subject");
const TeacherAssignment = require("../models/TeacherAssignment");
const TimetableSlot = require("../models/TimetableSlot");
const User = require("../models/User");

async function seedCurriculum() {
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI missing");
    process.exit(1);
  }

  console.log("Connecting to MongoDB Atlas...");
  await mongoose.connect(process.env.MONGO_URI);

  const session =
    (await AcademicSession.findOne({ isCurrent: true })) ||
    (await AcademicSession.findOne({ status: "Active" }));
  const dept = await Department.findOne({ code: "CSE" });
  const classSec = await ClassSection.findOne({ name: "B.Tech CSE - Sec A" });
  const teacherBhawna = await User.findOne({
    email: new RegExp("^Bhawna@geetauniversity\\.edu\\.in$", "i"),
  });

  if (!session || !dept || !classSec || !teacherBhawna) {
    throw new Error("Core session, department, class section, or teacher not found.");
  }

  // 1. Seed Subject CS101
  let sub1 = await Subject.findOne({ code: "CS101" });
  if (!sub1) {
    sub1 = await Subject.create({
      academicSessionId: session._id,
      departmentId: dept._id,
      name: "Programming in C",
      code: "CS101",
      semester: 1,
      type: "Theory",
      credits: 4,
      weeklyLectures: 4,
      status: "Active",
    });
    console.log("✓ Created Subject: CS101 - Programming in C");
  } else {
    console.log("ℹ Subject CS101 already exists.");
  }

  // 2. Seed Subject CS102
  let sub2 = await Subject.findOne({ code: "CS102" });
  if (!sub2) {
    sub2 = await Subject.create({
      academicSessionId: session._id,
      departmentId: dept._id,
      name: "Digital Logic Design",
      code: "CS102",
      semester: 1,
      type: "Theory",
      credits: 4,
      weeklyLectures: 3,
      status: "Active",
    });
    console.log("✓ Created Subject: CS102 - Digital Logic Design");
  } else {
    console.log("ℹ Subject CS102 already exists.");
  }

  // 3. Seed Teacher Assignment for Bhawna -> CS101
  let assign1 = await TeacherAssignment.findOne({
    teacherId: teacherBhawna._id,
    classSectionId: classSec._id,
    subjectId: sub1._id,
  });
  if (!assign1) {
    assign1 = await TeacherAssignment.create({
      academicSessionId: session._id,
      classSectionId: classSec._id,
      subjectId: sub1._id,
      teacherId: teacherBhawna._id,
      isPrimary: true,
      status: "Active",
    });
    console.log("✓ Assigned Bhawna to B.Tech CSE - Sec A for CS101");
  } else {
    console.log("ℹ Teacher assignment for Bhawna already exists.");
  }

  // 4. Seed Timetable Slot: Monday Period 1 -> CS101 with Bhawna
  let slot1 = await TimetableSlot.findOne({
    academicSessionId: session._id,
    classSectionId: classSec._id,
    dayOfWeek: "Monday",
    periodNumber: 1,
  });
  if (!slot1) {
    slot1 = await TimetableSlot.create({
      academicSessionId: session._id,
      classSectionId: classSec._id,
      subjectId: sub1._id,
      teacherId: teacherBhawna._id,
      dayOfWeek: "Monday",
      periodNumber: 1,
      roomNo: "Room-204",
      status: "Active",
    });
    console.log("✓ Created Timetable Slot: Monday Period 1 -> CS101 (Room-204)");
  } else {
    console.log("ℹ Timetable slot for Monday Period 1 already exists.");
  }

  console.log("\n✅ Initial curriculum seeded successfully.");
  await mongoose.disconnect();
}

if (require.main === module) {
  seedCurriculum().catch((err) => {
    console.error("Seeding failed:", err);
    process.exit(1);
  });
}

module.exports = seedCurriculum;
