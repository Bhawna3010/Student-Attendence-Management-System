/**
 * Notification Helper — the ONE way features create notifications.
 * File: backend/utils/notify.js
 *
 *   const { notifyUsers, notifyRole } = require("../utils/notify");
 *   await notifyUsers([userId], {
 *     type: "LEAVE_DECISION", title: "Leave approved",
 *     message: "Your leave for 4–6 Dec was approved.", link: "/leaves",
 *     severity: "success", email: true, dedupeKey: "leave:<id>:decision",
 *   });
 *
 * - Always stores an in-app notification.
 * - If `email: true` and SMTP is configured (SMTP_HOST etc. in backend/.env),
 *   also emails the user. Without SMTP it records emailStatus "skipped".
 * - Never throws: notification failures must not break the main action.
 * - Duplicate (userId, dedupeKey) pairs are silently ignored.
 */
const Notification = require("../models/Notification");
const User = require("../models/User");

let transporter = null;
let transporterChecked = false;

function getTransporter() {
  if (transporterChecked) return transporter;
  transporterChecked = true;
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST) return null;
  try {
    const nodemailer = require("nodemailer");
    transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT || 587),
      secure: Number(SMTP_PORT) === 465,
      auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
    });
  } catch (err) {
    console.error("[notify] Could not initialise email transport:", err.message);
    transporter = null;
  }
  return transporter;
}

function isEmailConfigured() {
  return Boolean(getTransporter());
}

async function sendEmail(to, subject, text) {
  const t = getTransporter();
  if (!t) return "skipped";
  try {
    await t.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER || "Attendify <no-reply@attendify.local>",
      to,
      subject,
      text,
    });
    return "sent";
  } catch (err) {
    console.error("[notify] Email failed:", err.message);
    return "failed";
  }
}

// Make sure the unique dedupe index exists before the first insert (dedupe relies on it).
let indexesReady = null;
function ensureIndexes() {
  if (!indexesReady) indexesReady = Notification.init().catch((err) => {
    indexesReady = null;
    console.error("[notify] Index init failed:", err.message);
  });
  return indexesReady;
}

/**
 * @param {Array<string|ObjectId>} userIds
 * @param {{type?:string,title:string,message:string,link?:string,severity?:string,email?:boolean,dedupeKey?:string}} payload
 * @returns {Promise<number>} number of notifications created
 */
async function notifyUsers(userIds, payload) {
  try {
    const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
    if (ids.length === 0) return 0;
    await ensureIndexes();
    const { type = "SYSTEM", title, message, link = "", severity = "info", email = false, dedupeKey = null } = payload;

    let users = [];
    if (email) users = await User.find({ _id: { $in: ids } }).select("email name").lean();
    const emailById = new Map(users.map((u) => [String(u._id), u]));

    let created = 0;
    for (const userId of ids) {
      let emailStatus = "not_requested";
      try {
        const doc = await Notification.create({ userId, type, title, message, link, severity, dedupeKey, emailStatus });
        created++;
        if (email && emailById.get(userId)?.email) {
          emailStatus = await sendEmail(emailById.get(userId).email, `Attendify: ${title}`, `${message}\n\n— Attendify`);
          await Notification.updateOne({ _id: doc._id }, { $set: { emailStatus } });
        }
      } catch (err) {
        if (err && err.code === 11000) continue; // duplicate dedupeKey: already notified
        console.error("[notify] Failed to create notification:", err.message);
      }
    }
    return created;
  } catch (err) {
    console.error("[notify] notifyUsers error:", err.message);
    return 0;
  }
}

/** Notify every approved user with the given role(s). */
async function notifyRole(roles, payload) {
  const list = Array.isArray(roles) ? roles : [roles];
  const users = await User.find({ role: { $in: list }, isApproved: { $ne: false } }).select("_id").lean();
  return notifyUsers(users.map((u) => u._id), payload);
}

module.exports = { notifyUsers, notifyRole, sendEmail, isEmailConfigured };
