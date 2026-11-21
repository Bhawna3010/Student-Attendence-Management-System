const mongoose = require("mongoose");

/**
 * Validates whether a given string is a valid MongoDB ObjectId.
 */
function isValidObjectId(id) {
  if (!id) return false;
  return mongoose.isValidObjectId(id);
}

/**
 * Validates that start date is before end date.
 */
function isValidDateRange(startDate, endDate) {
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return false;
  }
  return start <= end;
}

/**
 * Validates 24-hour time format (HH:mm) and ensures startTime < endTime.
 */
function isValidTimeRange(startTime, endTime) {
  const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;
  if (!timeRegex.test(startTime) || !timeRegex.test(endTime)) {
    return false;
  }

  const [startH, startM] = startTime.split(":").map(Number);
  const [endH, endM] = endTime.split(":").map(Number);

  const startMinutes = startH * 60 + startM;
  const endMinutes = endH * 60 + endM;

  return startMinutes < endMinutes;
}

/**
 * Validates date string in YYYY-MM-DD format.
 */
function isValidDateFormat(dateStr) {
  if (typeof dateStr !== "string") return false;
  const regex = /^\d{4}-\d{2}-\d{2}$/;
  if (!regex.test(dateStr)) return false;
  const d = new Date(dateStr);
  return !isNaN(d.getTime());
}

/**
 * Helper to escape regex special characters safely
 */
function escapeRegex(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

module.exports = {
  isValidObjectId,
  isValidDateRange,
  isValidTimeRange,
  isValidDateFormat,
  escapeRegex,
};
