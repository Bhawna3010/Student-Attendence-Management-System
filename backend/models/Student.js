const mongoose = require("mongoose");

const studentSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
  },

  rollNo: {
    type: String,
    required: true,
    unique: true,
  },

  className: {
    type: String,
    required: true,
  },

  email: {
    type: String,
    required: true,
  },

  attendance: {
    type: Number,
    default: 0,
  },

  // Student Account Reference (Phase 2E Step 5B)
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },

  // Academic Structure References (Phase 2)
  classSectionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "ClassSection",
    default: null,
  },

  academicSessionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "AcademicSession",
    default: null,
  },

  semester: {
    type: Number,
    default: null,
  },

  section: {
    type: String,
    default: null,
  },

  status: {
    type: String,
    enum: ["Active", "Suspended", "Graduated"],
    default: "Active",
  },
});

// Partial unique index: enforces unique user linkage for ObjectIds, allows multiple nulls
studentSchema.index(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: { userId: { $type: "objectId" } },
    name: "student_user_id_unique_partial",
  }
);

const Student = mongoose.model("Student", studentSchema);

module.exports = Student;