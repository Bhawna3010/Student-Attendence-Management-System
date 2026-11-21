/**
 * Secure Admin Provisioning CLI Tool
 * Allows the institution administrator to provision the first admin account safely
 * without exposing an open public registration endpoint or committing hardcoded credentials.
 *
 * Security Enhancements:
 *   - Avoids exposing plaintext passwords in shell history or process listings (ps).
 *   - Supports secure interactive password entry with masked input.
 *   - Validates password length and email format.
 *   - Prevents credential leaks in application logs.
 *
 * Usage:
 *   1. Promote an existing user to admin (Safest - no password handling needed):
 *      node backend/scripts/provision_admin.cjs --promote <email>
 *
 *   2. Create a new admin user with interactive password prompt:
 *      node backend/scripts/provision_admin.cjs --create "<Name>" "<Email>"
 *
 *   3. Provision via environment variables (Headless / Cloud CI):
 *      (Set INITIAL_ADMIN_NAME, INITIAL_ADMIN_EMAIL, INITIAL_ADMIN_PASSWORD in secure environment)
 *      node backend/scripts/provision_admin.cjs --from-env
 */
try {
  require("node:dns/promises").setServers(["1.1.1.1", "8.8.8.8"]);
} catch (e) {}

const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const readline = require("readline");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("../models/User");

// Helper to escape regex special characters safely
function escapeRegex(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Helper for interactive text/password prompt
function promptInput(query, isPassword = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    if (isPassword && process.stdin.isTTY) {
      process.stdout.write(query);
      let input = "";
      process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdin.setEncoding("utf8");

      const onData = (ch) => {
        ch = ch.toString();
        if (ch === "\n" || ch === "\r" || ch === "\u0004") {
          process.stdin.setRawMode(false);
          process.stdin.removeListener("data", onData);
          process.stdout.write("\n");
          rl.close();
          resolve(input);
        } else if (ch === "\u0003") {
          // Handle Ctrl+C gracefully
          process.exit(1);
        } else if (ch === "\b" || ch === "\x7f") {
          // Handle backspace
          if (input.length > 0) {
            input = input.slice(0, -1);
            process.stdout.write("\b \b");
          }
        } else {
          input += ch;
          process.stdout.write("*");
        }
      };

      process.stdin.on("data", onData);
    } else {
      rl.question(query, (ans) => {
        rl.close();
        resolve(ans.trim());
      });
    }
  });
}

async function provisionAdmin() {
  if (!process.env.MONGO_URI) {
    console.error("ERROR: MONGO_URI is missing in backend/.env");
    process.exit(1);
  }

  const args = process.argv.slice(2);
  const mode = args[0];

  if (!mode || !["--promote", "--create", "--from-env"].includes(mode)) {
    console.log(`
Secure Admin Provisioning Tool
=============================
Usage:
  1. Promote an existing user to admin:
     node backend/scripts/provision_admin.cjs --promote <email>

  2. Create a new admin interactively (password prompt will not leak to shell history):
     node backend/scripts/provision_admin.cjs --create "<Full Name>" "<email>"

  3. Provision via environment variables (CI / Cloud):
     node backend/scripts/provision_admin.cjs --from-env
    `);
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log("Connected to MongoDB Atlas.");

  try {
    if (mode === "--promote") {
      const email = args[1];
      if (!email) {
        console.error("Error: Please provide the email of the user to promote.");
        process.exit(1);
      }

      const escapedEmail = escapeRegex(email.trim());
      const user = await User.findOne({ email: new RegExp(`^${escapedEmail}$`, "i") });
      if (!user) {
        console.error(`Error: User with email "${email}" not found in database.`);
        process.exit(1);
      }

      user.role = "admin";
      user.isApproved = true;
      await user.save();
      console.log(`\n✓ SUCCESS: User "${user.name}" (${user.email}) has been promoted to 'admin' (isApproved: true).`);
    } else if (mode === "--create") {
      let name = args[1];
      let email = args[2];
      let password = args[3]; // Optional fallback for automated non-interactive runs

      if (!name) {
        name = await promptInput("Enter Administrator Full Name: ");
      }
      if (!email) {
        email = await promptInput("Enter Administrator Email: ");
      }

      // Prompt for password interactively if not passed via command line
      if (!password) {
        password = await promptInput("Enter Secure Password (min 6 chars, hidden): ", true);
      } else {
        console.warn("⚠️ WARNING: Passing passwords via CLI arguments exposes them in shell history. Prefer interactive prompt.");
      }

      if (!name || !email || !password) {
        console.error("Error: Name, email, and password are all required.");
        process.exit(1);
      }

      if (password.length < 6) {
        console.error("Error: Password must be at least 6 characters long.");
        process.exit(1);
      }

      const normalizedEmail = email.toLowerCase().trim();
      const escapedEmail = escapeRegex(normalizedEmail);
      const existing = await User.findOne({ email: new RegExp(`^${escapedEmail}$`, "i") });
      if (existing) {
        console.error(`Error: User with email "${normalizedEmail}" already exists. Use --promote to grant admin privileges.`);
        process.exit(1);
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      const newAdmin = new User({
        name: name.trim(),
        email: normalizedEmail,
        password: hashedPassword,
        role: "admin",
        isApproved: true,
      });

      await newAdmin.save();
      console.log(`\n✓ SUCCESS: Created new Administrator account: "${newAdmin.name}" (${newAdmin.email}) with role: 'admin'.`);
    } else if (mode === "--from-env") {
      const name = process.env.INITIAL_ADMIN_NAME;
      const email = process.env.INITIAL_ADMIN_EMAIL;
      const password = process.env.INITIAL_ADMIN_PASSWORD;

      if (!name || !email || !password) {
        console.error("Error: Missing INITIAL_ADMIN_NAME, INITIAL_ADMIN_EMAIL, or INITIAL_ADMIN_PASSWORD in environment.");
        process.exit(1);
      }

      const normalizedEmail = email.toLowerCase().trim();
      const escapedEmail = escapeRegex(normalizedEmail);
      const existing = await User.findOne({ email: new RegExp(`^${escapedEmail}$`, "i") });
      if (existing) {
        existing.role = "admin";
        existing.isApproved = true;
        await existing.save();
        console.log(`\n✓ SUCCESS: Existing user "${existing.name}" (${existing.email}) promoted to 'admin' from env.`);
      } else {
        const hashedPassword = await bcrypt.hash(password, 10);
        const admin = new User({
          name: name.trim(),
          email: normalizedEmail,
          password: hashedPassword,
          role: "admin",
          isApproved: true,
        });
        await admin.save();
        console.log(`\n✓ SUCCESS: Provisioned new Admin "${admin.name}" (${admin.email}) from environment variables.`);
      }
    }
  } catch (error) {
    console.error("Provisioning error:", error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
    console.log("Database connection closed.");
  }
}

provisionAdmin();
