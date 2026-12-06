/**
 * Parent portal routes (mounted at /api/parent behind authMiddleware)
 */
const express = require("express");
const authorize = require("../middleware/authorize");
const parentController = require("../controllers/parentController");

const router = express.Router();

// ---- Admin: parent account management ----
router.post("/accounts", authorize("admin"), parentController.createParentAccount);
router.get("/accounts", authorize("admin"), parentController.listParentAccounts);
router.put("/accounts/:id", authorize("admin"), parentController.updateParentAccount);
router.delete("/accounts/:id", authorize("admin"), parentController.deleteParentAccount);

// ---- Parent self-service (linked children only) ----
router.get("/children", authorize("parent"), parentController.getChildren);
router.get("/children/:studentId/summary", authorize("parent"), parentController.getChildSummary);
router.get("/children/:studentId/calendar", authorize("parent"), parentController.getChildCalendar);
router.get("/children/:studentId/monthly-report", authorize("parent"), parentController.getMonthlyReport);

module.exports = router;
