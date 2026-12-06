/**
 * Substitution helpers shared with other features.
 * File: backend/utils/substitution.js
 */
const mongoose = require("mongoose");
const Substitution = require("../models/Substitution");

/**
 * Returns the Active Substitution (lean) in which `teacherId` is the substitute
 * for the lecture of `classSectionId` / `subjectId` on `date` in `periodNumber`,
 * or null when there is none (or any argument is missing/invalid).
 *
 * Intended for attendance authorization: a substitute may mark attendance for
 * the lecture they are covering.
 */
async function findActiveSubstitution({ teacherId, classSectionId, subjectId, date, periodNumber } = {}) {
  if (!teacherId || !classSectionId || !subjectId || !date || periodNumber === undefined || periodNumber === null) {
    return null;
  }
  const ids = [teacherId, classSectionId, subjectId].map(String);
  if (!ids.every((id) => mongoose.isValidObjectId(id))) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return null;
  const period = Number(periodNumber);
  if (!Number.isFinite(period)) return null;

  return Substitution.findOne({
    substituteTeacherId: ids[0],
    classSectionId: ids[1],
    subjectId: ids[2],
    date: String(date),
    periodNumber: period,
    status: "Active",
  }).lean();
}

module.exports = { findActiveSubstitution };
