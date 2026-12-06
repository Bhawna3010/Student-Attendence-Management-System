const mongoose = require("mongoose");

/**
 * Room registry used for timetable room allocation and free-room lookups.
 * `nameKey` is the lower-cased, whitespace-normalised name and carries the
 * unique index so "Room 201" and "room 201" are the same room.
 */
const ROOM_TYPES = ["Classroom", "Lab", "Seminar Hall", "Auditorium"];

function normalizeRoomName(name) {
  return String(name || "").trim().replace(/\s+/g, " ").toLowerCase();
}

const roomSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    nameKey: { type: String, required: true, unique: true },
    building: { type: String, default: "", trim: true, maxlength: 80 },
    capacity: { type: Number, default: 60, min: 1, max: 2000 },
    type: { type: String, enum: ROOM_TYPES, default: "Classroom" },
    status: { type: String, enum: ["Active", "Inactive"], default: "Active" },
  },
  { timestamps: true }
);

roomSchema.pre("validate", function setNameKey() {
  if (this.name) {
    this.name = String(this.name).trim().replace(/\s+/g, " ");
    this.nameKey = normalizeRoomName(this.name);
  }
});

const Room = mongoose.model("Room", roomSchema);

module.exports = Room;
module.exports.ROOM_TYPES = ROOM_TYPES;
module.exports.normalizeRoomName = normalizeRoomName;
