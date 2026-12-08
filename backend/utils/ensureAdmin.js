/**
 * Ensure an admin login exists at server start-up.
 * File: backend/utils/ensureAdmin.js
 *
 * Reads INITIAL_ADMIN_EMAIL / INITIAL_ADMIN_PASSWORD (and optional INITIAL_ADMIN_NAME)
 * from the environment (e.g. the Render dashboard), so no password lives in the code.
 * - No account with that email: creates an approved admin.
 * - Account exists: makes it an approved admin and sets the password from the env.
 * Does nothing when the variables are not set.
 */
const bcrypt = require("bcryptjs");
const User = require("../models/User");

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function ensureAdminFromEnv() {
  const email = (process.env.INITIAL_ADMIN_EMAIL || "").toLowerCase().trim();
  const password = process.env.INITIAL_ADMIN_PASSWORD || "";
  const name = (process.env.INITIAL_ADMIN_NAME || "").trim() || "Administrator";
  if (!email || !password) return null;

  if (password.length < 6) {
    console.warn("ensureAdmin: INITIAL_ADMIN_PASSWORD is shorter than 6 characters; skipped.");
    return null;
  }

  const existing = await User.findOne({ email: new RegExp(`^${escapeRegex(email)}$`, "i") });
  if (!existing) {
    await User.create({
      name,
      email,
      password: await bcrypt.hash(password, 10),
      role: "admin",
      isApproved: true,
    });
    console.log(`ensureAdmin: created admin ${email}`);
    return "created";
  }

  let changed = false;
  if (existing.role !== "admin") { existing.role = "admin"; changed = true; }
  if (existing.isApproved !== true) { existing.isApproved = true; changed = true; }
  if (!(await bcrypt.compare(password, existing.password || ""))) {
    existing.password = await bcrypt.hash(password, 10);
    changed = true;
  }
  if (changed) {
    await existing.save();
    console.log(`ensureAdmin: updated admin ${email}`);
    return "updated";
  }
  return "unchanged";
}

module.exports = { ensureAdminFromEnv };
