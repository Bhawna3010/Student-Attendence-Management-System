/**
 * Substitution, room allocation & schedule calendar routes
 * Mounted at /api/substitutions behind authMiddleware (see app.js).
 */
const express = require("express");
const authorize = require("../middleware/authorize");
const ctrl = require("../controllers/substitutionController");

const router = express.Router();

// ---- Rooms (static paths before /rooms/:id) ----
router.get("/rooms/availability", authorize("admin", "teacher"), ctrl.getRoomAvailability);
router.get("/rooms", authorize("admin", "teacher"), ctrl.listRooms);
router.post("/rooms", authorize("admin"), ctrl.createRoom);
router.put("/rooms/:id", authorize("admin"), ctrl.updateRoom);
router.delete("/rooms/:id", authorize("admin"), ctrl.deleteRoom);

// ---- Calendar & helpers ----
router.get("/calendar", authorize("admin", "teacher"), ctrl.getCalendar);
router.get("/available-teachers", authorize("admin"), ctrl.getAvailableTeachers);

// ---- Substitutions ----
router.get("/", authorize("admin", "teacher"), ctrl.listSubstitutions);
router.post("/", authorize("admin"), ctrl.createSubstitution);
router.put("/:id/cancel", authorize("admin"), ctrl.cancelSubstitution);

module.exports = router;
