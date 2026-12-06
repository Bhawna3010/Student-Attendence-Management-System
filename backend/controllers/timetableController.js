const TimetableSlot = require("../models/TimetableSlot");
const AcademicSession = require("../models/AcademicSession");
const ClassSection = require("../models/ClassSection");
const Subject = require("../models/Subject");
const PeriodSlot = require("../models/PeriodSlot");
const TeacherAssignment = require("../models/TeacherAssignment");
const User = require("../models/User");
const Student = require("../models/Student");
const { recordAuditEvent, runInTransaction } = require("../utils/auditLogger");

const { isValidObjectId, escapeRegex } = require("../utils/validators");
const Room = require("../models/Room");

// Room allocation guard: a room registered as Inactive cannot be allocated
async function findInactiveRoom(roomName) {
  if (!roomName || !String(roomName).trim()) return null;
  return Room.findOne({ nameKey: Room.normalizeRoomName(roomName), status: "Inactive" }).lean();
}

const VALID_DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

// Helper to check if a teacher is assigned to a class section
async function isTeacherAssignedToClass(teacherUserId, classSectionId) {
  const hasAssignment = await TeacherAssignment.exists({
    teacherId: teacherUserId,
    classSectionId: classSectionId,
    status: "Active",
  });
  if (hasAssignment) return true;

  const hasSlot = await TimetableSlot.exists({
    teacherId: teacherUserId,
    classSectionId: classSectionId,
    status: "Active",
  });
  return Boolean(hasSlot);
}

// =====================================================================
// TIMETABLE CONTROLLERS
// =====================================================================

// Create Timetable Slot with Collision Prevention (Admin Only)
exports.createTimetableSlot = async (req, res) => {
  try {
    const {
      academicSessionId,
      classSectionId,
      subjectId,
      teacherId,
      dayOfWeek,
      periodNumber,
      roomNo,
    } = req.body;

    if (
      !academicSessionId ||
      !classSectionId ||
      !subjectId ||
      !teacherId ||
      !dayOfWeek ||
      periodNumber === undefined
    ) {
      return res.status(400).json({
        message:
          "academicSessionId, classSectionId, subjectId, teacherId, dayOfWeek, and periodNumber are required.",
      });
    }

    if (
      !isValidObjectId(academicSessionId) ||
      !isValidObjectId(classSectionId) ||
      !isValidObjectId(subjectId) ||
      !isValidObjectId(teacherId)
    ) {
      return res.status(400).json({ message: "Invalid ObjectId in timetable payload." });
    }

    if (!VALID_DAYS.includes(dayOfWeek)) {
      return res.status(400).json({
        message: `Invalid day of week. Allowed values: ${VALID_DAYS.join(", ")}.`,
      });
    }

    // Verify referenced entities exist
    const [session, classSection, subject, teacherUser, periodSlot] =
      await Promise.all([
        AcademicSession.findById(academicSessionId),
        ClassSection.findById(classSectionId),
        Subject.findById(subjectId),
        User.findById(teacherId),
        PeriodSlot.findOne({ periodNumber: Number(periodNumber) }),
      ]);

    if (!session) {
      return res.status(404).json({ message: "Academic Session not found." });
    }
    if (session.status !== "Active" && session.status !== "Upcoming") {
      return res.status(400).json({
        message: `Academic Session "${session.name}" is archived or inactive.`,
      });
    }

    if (!classSection) {
      return res.status(404).json({ message: "Class Section not found." });
    }
    if (classSection.status !== "Active") {
      return res.status(400).json({
        message: `Class Section "${classSection.name}" is archived or inactive.`,
      });
    }

    if (classSection.academicSessionId.toString() !== session._id.toString()) {
      return res.status(400).json({
        message: `Class Section "${classSection.name}" does not belong to Academic Session "${session.name}".`,
      });
    }

    if (!subject) {
      return res.status(404).json({ message: "Subject not found." });
    }
    if (!teacherUser) {
      return res.status(404).json({ message: "Teacher account not found." });
    }
    if (!["teacher", "admin"].includes(teacherUser.role)) {
      return res.status(400).json({
        message: "Assigned user must have 'teacher' or 'admin' role.",
      });
    }
    if (teacherUser.role === "teacher" && teacherUser.isApproved === false) {
      return res.status(403).json({
        message: "Teacher account is pending approval and cannot be scheduled.",
      });
    }
    if (!periodSlot) {
      return res.status(404).json({
        message: `Period Slot number ${periodNumber} does not exist in institutional schedule.`,
      });
    }
    if (periodSlot.status !== "Active") {
      return res.status(400).json({
        message: `Period Slot ${periodNumber} (${periodSlot.name}) is inactive.`,
      });
    }
    if (periodSlot.isBreak === true) {
      return res.status(400).json({
        message: `Cannot schedule lectures during designated break period "${periodSlot.name}".`,
      });
    }

    // -----------------------------------------------------------------
    // CONFLICT PREVENTION 1: Classroom / Class Section Collision
    // A class section cannot have 2 subjects scheduled in the same period on the same day
    // -----------------------------------------------------------------
    const classConflict = await TimetableSlot.findOne({
      academicSessionId,
      classSectionId,
      dayOfWeek,
      periodNumber: Number(periodNumber),
      status: "Active",
    }).populate("subjectId", "name code");

    if (classConflict) {
      return res.status(409).json({
        message: `Classroom Collision: "${classSection.name}" already has "${classConflict.subjectId?.name || "another lecture"}" scheduled on ${dayOfWeek} during Period ${periodNumber}.`,
        conflictType: "CLASS_COLLISION",
        existingSlot: classConflict,
      });
    }

    // -----------------------------------------------------------------
    // CONFLICT PREVENTION 2: Teacher Double-Booking
    // A teacher cannot teach two different classes in the same period on the same day
    // -----------------------------------------------------------------
    const teacherConflict = await TimetableSlot.findOne({
      academicSessionId,
      teacherId,
      dayOfWeek,
      periodNumber: Number(periodNumber),
      status: "Active",
    }).populate("classSectionId", "name");

    if (teacherConflict) {
      return res.status(409).json({
        message: `Teacher Collision: Teacher "${teacherUser.name}" is already scheduled for class "${teacherConflict.classSectionId?.name || "another class"}" on ${dayOfWeek} during Period ${periodNumber}.`,
        conflictType: "TEACHER_COLLISION",
        existingSlot: teacherConflict,
      });
    }

    // -----------------------------------------------------------------
    // CONFLICT PREVENTION 3: Room Collision
    // A room cannot be booked for two different classes in the same period on the same day
    // -----------------------------------------------------------------
    const trimmedRoom = (roomNo && roomNo.trim()) || "Main Hall";
    const inactiveRoom = await findInactiveRoom(trimmedRoom);
    if (inactiveRoom) {
      return res.status(400).json({
        message: `Room "${inactiveRoom.name}" is marked Inactive and cannot be allocated.`,
        conflictType: "ROOM_INACTIVE",
      });
    }

    const roomConflict = await TimetableSlot.findOne({
      academicSessionId,
      dayOfWeek,
      periodNumber: Number(periodNumber),
      roomNo: new RegExp(`^${escapeRegex(trimmedRoom)}$`, "i"),
      status: "Active",
    }).populate("classSectionId", "name");

    if (roomConflict) {
      return res.status(409).json({
        message: `Room Collision: Room "${trimmedRoom}" is already booked for class "${roomConflict.classSectionId?.name || "another class"}" on ${dayOfWeek} during Period ${periodNumber}.`,
        conflictType: "ROOM_COLLISION",
        existingSlot: roomConflict,
      });
    }

    // -----------------------------------------------------------------
    // TEACHER ASSIGNMENT VERIFICATION
    // Teacher must have an active assignment for this class section and subject
    // -----------------------------------------------------------------
    const hasAssignment = await TeacherAssignment.findOne({
      academicSessionId,
      classSectionId,
      subjectId,
      teacherId,
      status: "Active",
    });

    if (!hasAssignment) {
      return res.status(400).json({
        message: `Invalid Teacher Assignment: Teacher "${teacherUser.name}" does not have an active assignment for Subject "${subject.name}" in "${classSection.name}".`,
      });
    }

    let createdSlot;
    await runInTransaction(async (session) => {
      const timetableSlot = new TimetableSlot({
        academicSessionId,
        classSectionId,
        subjectId,
        teacherId,
        dayOfWeek,
        periodNumber: Number(periodNumber),
        roomNo: trimmedRoom,
        status: "Active",
      });

      await timetableSlot.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "TIMETABLE_SLOT_CREATE",
        entityType: "TimetableSlot",
        entityId: timetableSlot._id,
        metadata: {
          academicSessionId: timetableSlot.academicSessionId,
          classSectionId: timetableSlot.classSectionId,
          subjectId: timetableSlot.subjectId,
          teacherId: timetableSlot.teacherId,
          dayOfWeek: timetableSlot.dayOfWeek,
          periodNumber: timetableSlot.periodNumber,
          roomNo: timetableSlot.roomNo,
        },
      });

      createdSlot = timetableSlot;
    });

    res.status(201).json({
      message: "Timetable slot scheduled successfully.",
      slot: createdSlot,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error scheduling timetable slot", error: error.message });
  }
};

// List Timetable Slots (Admin: all/filtered; Teacher: strictly own slots)
exports.getTimetableSlots = async (req, res) => {
  try {
    const query = {};

    if (req.user?.role === "teacher") {
      const teacherUserId = req.user.userId || req.user.id || req.user._id;
      query.teacherId = teacherUserId;
      query.status = "Active";

      if (req.query.dayOfWeek) {
        if (!VALID_DAYS.includes(req.query.dayOfWeek)) {
          return res.status(400).json({ message: "Invalid dayOfWeek parameter." });
        }
        query.dayOfWeek = req.query.dayOfWeek;
      }
      if (req.query.academicSessionId) {
        if (!isValidObjectId(req.query.academicSessionId)) {
          return res.status(400).json({ message: "Invalid academicSessionId format." });
        }
        query.academicSessionId = req.query.academicSessionId;
      }
    } else {
      if (req.query.academicSessionId) {
        if (!isValidObjectId(req.query.academicSessionId)) {
          return res.status(400).json({ message: "Invalid academicSessionId format." });
        }
        query.academicSessionId = req.query.academicSessionId;
      }
      if (req.query.classSectionId) {
        if (!isValidObjectId(req.query.classSectionId)) {
          return res.status(400).json({ message: "Invalid classSectionId format." });
        }
        query.classSectionId = req.query.classSectionId;
      }
      if (req.query.teacherId) {
        if (!isValidObjectId(req.query.teacherId)) {
          return res.status(400).json({ message: "Invalid teacherId format." });
        }
        query.teacherId = req.query.teacherId;
      }
      if (req.query.dayOfWeek) {
        if (!VALID_DAYS.includes(req.query.dayOfWeek)) {
          return res.status(400).json({ message: "Invalid dayOfWeek parameter." });
        }
        query.dayOfWeek = req.query.dayOfWeek;
      }
      if (req.query.status) {
        query.status = req.query.status;
      }
    }

    const slots = await TimetableSlot.find(query)
      .populate({
        path: "classSectionId",
        select: "name degree semester section departmentId",
        populate: { path: "departmentId", select: "name code" },
      })
      .populate("subjectId", "name code type credits")
      .populate("teacherId", "name email role")
      .populate("academicSessionId", "name isCurrent")
      .sort({ dayOfWeek: 1, periodNumber: 1 });

    res.status(200).json(slots);
  } catch (error) {
    res.status(500).json({ message: "Error fetching timetable slots", error: error.message });
  }
};

// Get Timetable Slot by ID
exports.getTimetableSlotById = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid timetable slot ID format." });
    }

    const slot = await TimetableSlot.findById(req.params.id)
      .populate("classSectionId", "name degree semester section")
      .populate("subjectId", "name code type credits")
      .populate("teacherId", "name email role")
      .populate("academicSessionId", "name isCurrent");

    if (!slot) {
      return res.status(404).json({ message: "Timetable slot not found." });
    }

    // Teacher Scoping Check (IDOR prevention)
    if (
      req.user?.role === "teacher" &&
      slot.teacherId?._id?.toString() !== req.user.userId
    ) {
      return res.status(403).json({
        message: "Forbidden. You are not authorized to view this timetable slot.",
      });
    }

    res.status(200).json(slot);
  } catch (error) {
    res.status(500).json({ message: "Error fetching timetable slot", error: error.message });
  }
};

// Get Weekly Timetable Matrix for a Specific Class Section
// Accessible by Admin, Assigned Teachers, or Enrolled Students
exports.getClassTimetable = async (req, res) => {
  try {
    const { classSectionId } = req.params;

    if (!isValidObjectId(classSectionId)) {
      return res.status(400).json({ message: "Invalid class section ID format." });
    }

    const classSection = await ClassSection.findById(classSectionId)
      .populate("departmentId", "name code")
      .populate("academicSessionId", "name isCurrent");

    if (!classSection) {
      return res.status(404).json({ message: "Class Section not found." });
    }

    // Authorization & Scoping Checks:
    if (req.user?.role === "teacher") {
      const authorized = await isTeacherAssignedToClass(req.user.userId, classSectionId);
      if (!authorized) {
        return res.status(403).json({
          message: "Forbidden. You are not assigned to teach this class section.",
        });
      }
    } else if (req.user?.role === "student") {
      const student = await Student.findOne({ email: req.user.email });
      if (!student || student.classSectionId?.toString() !== classSectionId) {
        return res.status(403).json({
          message: "Forbidden. You are not enrolled in this class section.",
        });
      }
    }

    const slots = await TimetableSlot.find({
      classSectionId,
      status: "Active",
    })
      .populate("subjectId", "name code type")
      .populate("teacherId", "name email")
      .sort({ periodNumber: 1 });

    // Group slots by Day of Week
    const scheduleByDay = {};
    for (const day of VALID_DAYS) {
      scheduleByDay[day] = slots.filter((s) => s.dayOfWeek === day);
    }

    res.status(200).json({
      classSection: {
        id: classSection._id,
        name: classSection.name,
        degree: classSection.degree,
        semester: classSection.semester,
        section: classSection.section,
        department: classSection.departmentId,
      },
      scheduleByDay,
      totalSlots: slots.length,
    });
  } catch (error) {
    res.status(500).json({ message: "Error fetching class timetable", error: error.message });
  }
};

// Get Teacher's Personal Weekly Schedule (Teacher Only)
exports.getMySchedule = async (req, res) => {
  try {
    const teacherUserId = req.user.userId;

    const slots = await TimetableSlot.find({
      teacherId: teacherUserId,
      status: "Active",
    })
      .populate("classSectionId", "name degree semester section")
      .populate("subjectId", "name code type")
      .populate("academicSessionId", "name isCurrent")
      .sort({ dayOfWeek: 1, periodNumber: 1 });

    const scheduleByDay = {};
    for (const day of VALID_DAYS) {
      scheduleByDay[day] = slots.filter((s) => s.dayOfWeek === day);
    }

    res.status(200).json({
      teacherId: teacherUserId,
      totalWeeklyLectures: slots.length,
      scheduleByDay,
    });
  } catch (error) {
    res.status(500).json({ message: "Error fetching teacher schedule", error: error.message });
  }
};

// Update Timetable Slot with Collision Checks (Admin Only)
exports.updateTimetableSlot = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid timetable slot ID format." });
    }

    const slot = await TimetableSlot.findById(req.params.id);
    if (!slot) {
      return res.status(404).json({ message: "Timetable slot not found." });
    }

    const {
      classSectionId,
      subjectId,
      teacherId,
      dayOfWeek,
      periodNumber,
      roomNo,
      status,
    } = req.body;

    const targetSession = slot.academicSessionId;
    const targetClass = classSectionId || slot.classSectionId;
    const targetSubject = subjectId || slot.subjectId;
    const targetTeacher = teacherId || slot.teacherId;
    const targetDay = dayOfWeek || slot.dayOfWeek;
    const targetPeriod = periodNumber !== undefined ? Number(periodNumber) : slot.periodNumber;

    if (dayOfWeek && !VALID_DAYS.includes(dayOfWeek)) {
      return res.status(400).json({
        message: `Invalid day of week. Allowed values: ${VALID_DAYS.join(", ")}.`,
      });
    }

    // If day, period, or class changed -> re-run class collision check
    if (dayOfWeek || periodNumber !== undefined || classSectionId) {
      const classConflict = await TimetableSlot.findOne({
        academicSessionId: targetSession,
        classSectionId: targetClass,
        dayOfWeek: targetDay,
        periodNumber: targetPeriod,
        status: "Active",
        _id: { $ne: slot._id },
      }).populate("subjectId", "name code");

      if (classConflict) {
        return res.status(409).json({
          message: `Classroom Collision: This class already has "${classConflict.subjectId?.name || "another lecture"}" scheduled on ${targetDay} during Period ${targetPeriod}.`,
          conflictType: "CLASS_COLLISION",
        });
      }
    }

    // If day, period, or teacher changed -> re-run teacher collision check
    if (dayOfWeek || periodNumber !== undefined || teacherId) {
      const teacherConflict = await TimetableSlot.findOne({
        academicSessionId: targetSession,
        teacherId: targetTeacher,
        dayOfWeek: targetDay,
        periodNumber: targetPeriod,
        status: "Active",
        _id: { $ne: slot._id },
      }).populate("classSectionId", "name");

      if (teacherConflict) {
        return res.status(409).json({
          message: `Teacher Collision: Teacher is already scheduled for "${teacherConflict.classSectionId?.name || "another class"}" on ${targetDay} during Period ${targetPeriod}.`,
          conflictType: "TEACHER_COLLISION",
        });
      }
    }

    // If day, period, or room changed -> re-run room collision check
    const targetRoom = roomNo !== undefined ? roomNo.trim() : slot.roomNo;
    if (roomNo !== undefined) {
      const inactiveRoom = await findInactiveRoom(targetRoom);
      if (inactiveRoom) {
        return res.status(400).json({
          message: `Room "${inactiveRoom.name}" is marked Inactive and cannot be allocated.`,
          conflictType: "ROOM_INACTIVE",
        });
      }
    }
    if (dayOfWeek || periodNumber !== undefined || roomNo !== undefined) {
      const roomConflict = await TimetableSlot.findOne({
        academicSessionId: targetSession,
        dayOfWeek: targetDay,
        periodNumber: targetPeriod,
        roomNo: new RegExp(`^${escapeRegex(targetRoom)}$`, "i"),
        status: "Active",
        _id: { $ne: slot._id },
      }).populate("classSectionId", "name");

      if (roomConflict) {
        return res.status(409).json({
          message: `Room Collision: Room "${targetRoom}" is already booked for class "${roomConflict.classSectionId?.name || "another class"}" on ${targetDay} during Period ${targetPeriod}.`,
          conflictType: "ROOM_COLLISION",
          existingSlot: roomConflict,
        });
      }
    }

    // Verify teacher assignment if teacher, subject, or class changed
    if (teacherId || subjectId || classSectionId) {
      const hasAssignment = await TeacherAssignment.findOne({
        academicSessionId: targetSession,
        classSectionId: targetClass,
        subjectId: targetSubject,
        teacherId: targetTeacher,
        status: "Active",
      });
      if (!hasAssignment) {
        return res.status(400).json({
          message: `Invalid Teacher Assignment: Selected teacher does not have an active assignment for this class section and subject.`,
        });
      }
    }

    let updatedSlot;
    await runInTransaction(async (session) => {
      slot.classSectionId = targetClass;
      slot.subjectId = targetSubject;
      slot.teacherId = targetTeacher;
      slot.dayOfWeek = targetDay;
      slot.periodNumber = targetPeriod;
      if (roomNo !== undefined) slot.roomNo = roomNo.trim();
      if (status) slot.status = status;

      await slot.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "TIMETABLE_SLOT_UPDATE",
        entityType: "TimetableSlot",
        entityId: slot._id,
        metadata: {
          classSectionId: slot.classSectionId,
          subjectId: slot.subjectId,
          teacherId: slot.teacherId,
          dayOfWeek: slot.dayOfWeek,
          periodNumber: slot.periodNumber,
          roomNo: slot.roomNo,
          status: slot.status,
        },
      });

      updatedSlot = slot;
    });

    res.status(200).json({
      message: "Timetable slot updated successfully.",
      slot: updatedSlot,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error updating timetable slot", error: error.message });
  }
};

// Safe Soft Delete / Cancel Timetable Slot (Admin Only)
exports.deleteTimetableSlot = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid timetable slot ID format." });
    }

    let cancelledSlot;
    await runInTransaction(async (session) => {
      const slot = await TimetableSlot.findById(req.params.id).session(session);
      if (!slot) {
        const err = new Error("Timetable slot not found.");
        err.statusCode = 404;
        throw err;
      }

      slot.status = "Cancelled";
      await slot.save({ session });

      await recordAuditEvent(session, {
        actorUserId: req.user?.userId || null,
        actorRole: req.user?.role || "admin",
        action: "TIMETABLE_SLOT_CANCEL",
        entityType: "TimetableSlot",
        entityId: slot._id,
        metadata: {
          status: "Cancelled",
          softDeleted: true,
        },
      });

      cancelledSlot = slot;
    });

    res.status(200).json({
      message: "Timetable slot status set to Cancelled.",
      slot: cancelledSlot,
      softDeleted: true,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || "Error cancelling timetable slot", error: error.message });
  }
};

// Suggest free rooms for a weekly slot (Admin)
// GET /api/timetable/rooms/suggest?dayOfWeek=&periodNumber=&classSectionId=&subjectId=&academicSessionId=&excludeSlotId=
exports.suggestRooms = async (req, res) => {
  try {
    const { dayOfWeek, classSectionId, subjectId, academicSessionId, excludeSlotId } = req.query;
    const periodNumber = Number(req.query.periodNumber);
    if (!VALID_DAYS.includes(dayOfWeek)) {
      return res.status(400).json({ message: `Invalid day of week. Allowed values: ${VALID_DAYS.join(", ")}.` });
    }
    if (!Number.isInteger(periodNumber) || periodNumber < 1) {
      return res.status(400).json({ message: "periodNumber must be a positive integer." });
    }
    for (const [key, val] of Object.entries({ classSectionId, subjectId, academicSessionId, excludeSlotId })) {
      if (val && !isValidObjectId(val)) return res.status(400).json({ message: `Invalid ${key} format.` });
    }

    let sessionId = academicSessionId || null;
    let classSection = null;
    if (classSectionId) {
      classSection = await ClassSection.findById(classSectionId).select("name capacity academicSessionId").lean();
      if (classSection && !sessionId) sessionId = classSection.academicSessionId;
    }
    if (!sessionId) {
      const current =
        (await AcademicSession.findOne({ isCurrent: true }).lean()) ||
        (await AcademicSession.findOne({ status: "Active" }).lean());
      sessionId = current?._id || null;
    }
    const subject = subjectId ? await Subject.findById(subjectId).select("name type").lean() : null;
    const wantsLab = Boolean(subject && ["Lab", "Practical"].includes(subject.type));
    const classSize = classSection?.capacity || null;

    const [registered, occupied] = await Promise.all([
      Room.find().lean(),
      sessionId
        ? TimetableSlot.find({
            academicSessionId: sessionId,
            dayOfWeek,
            periodNumber,
            status: "Active",
            ...(excludeSlotId ? { _id: { $ne: excludeSlotId } } : {}),
          })
            .populate("classSectionId", "name")
            .lean()
        : [],
    ]);
    const occupiedMap = new Map(occupied.map((s) => [Room.normalizeRoomName(s.roomNo || "Main Hall"), s]));

    // Registry rooms; when the registry is empty, fall back to room names already in use
    let candidates = registered.map((r) => ({ ...r, registered: true }));
    if (candidates.length === 0 && sessionId) {
      const names = await TimetableSlot.distinct("roomNo", { academicSessionId: sessionId, status: "Active" });
      candidates = names.filter(Boolean).map((name) => ({
        _id: null, name, nameKey: Room.normalizeRoomName(name), capacity: null, type: null, status: "Active", building: "", registered: false,
      }));
    }

    const rooms = candidates
      .filter((r) => r.status === "Active")
      .map((r) => {
        const occ = occupiedMap.get(r.nameKey);
        const fitsCapacity = classSize && r.capacity ? r.capacity >= classSize : null;
        const typeMatch = r.type ? (wantsLab ? r.type === "Lab" : r.type === "Classroom") : null;
        return {
          id: r._id,
          name: r.name,
          building: r.building || "",
          capacity: r.capacity,
          type: r.type,
          registered: r.registered,
          free: !occ,
          occupiedBy: occ ? occ.classSectionId?.name || "another class" : null,
          fitsCapacity,
          typeMatch,
        };
      });

    const score = (r) => (r.typeMatch === true ? 2 : 0) + (r.fitsCapacity !== false ? 1 : 0);
    const free = rooms
      .filter((r) => r.free)
      .sort((a, b) => score(b) - score(a) || (a.capacity || 0) - (b.capacity || 0) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    free.forEach((r, i) => {
      r.recommended = i === 0 || score(r) === score(free[0]);
    });

    res.status(200).json({
      dayOfWeek,
      periodNumber,
      classCapacity: classSize,
      wantsLab,
      rooms: free,
      occupied: rooms.filter((r) => !r.free),
    });
  } catch (error) {
    res.status(500).json({ message: "Error suggesting rooms", error: error.message });
  }
};
