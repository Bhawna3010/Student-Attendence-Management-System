require("../../helpers/testEnv.cjs");

const path = require("path");
const http = require("http");
const assert = require("assert");
const jwt = require("jsonwebtoken");
const app = require("../../../backend/server.js");

async function runTests() {
  console.log("Starting Automated Backend Auth Tests...");

  // Start express app on a dynamic test port
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Test server running at ${baseUrl}`);

  try {
    // Test 1: Public route GET / is accessible
    {
      const res = await fetch(`${baseUrl}/`);
      assert.strictEqual(res.status, 200);
      const text = await res.text();
      assert(text.toLowerCase().includes("running"));
      console.log("✓ Test 1: Public route GET / is accessible (Status 200)");
    }

    // Test 2: Public route POST /api/auth/login is accessible without token
    {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      // Should return 400 bad request (missing fields), NOT 401 access denied
      assert.strictEqual(res.status, 400);
      const data = await res.json();
      assert.strictEqual(data.message, "Please enter email and password");
      console.log("✓ Test 2: Public route /api/auth/login is accessible without token (Status 400 for empty body)");
    }

    // Test 3: Public route POST /api/auth/register is accessible without token
    {
      const res = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      // Should return 400 bad request (missing fields), NOT 401 access denied
      assert.strictEqual(res.status, 400);
      const data = await res.json();
      assert.strictEqual(data.message, "Please fill all fields");
      console.log("✓ Test 3: Public route /api/auth/register is accessible without token (Status 400 for empty body)");
    }

    // Test 4: Protected route GET /api/students rejected WITHOUT token
    {
      const res = await fetch(`${baseUrl}/api/students`);
      assert.strictEqual(res.status, 401);
      const data = await res.json();
      assert.strictEqual(data.message, "Access denied. No token provided.");
      console.log("✓ Test 4: GET /api/students rejected without token (Status 401)");
    }

    // Test 5: Protected route POST /api/students/add rejected WITHOUT token
    {
      const res = await fetch(`${baseUrl}/api/students/add`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Test" }),
      });
      assert.strictEqual(res.status, 401);
      const data = await res.json();
      assert.strictEqual(data.message, "Access denied. No token provided.");
      console.log("✓ Test 5: POST /api/students/add rejected without token (Status 401)");
    }

    // Test 6: Protected route GET /api/attendance rejected WITHOUT token
    {
      const res = await fetch(`${baseUrl}/api/attendance`);
      assert.strictEqual(res.status, 401);
      const data = await res.json();
      assert.strictEqual(data.message, "Access denied. No token provided.");
      console.log("✓ Test 6: GET /api/attendance rejected without token (Status 401)");
    }

    // Test 7: Protected route POST /api/attendance/save rejected WITHOUT token
    {
      const res = await fetch(`${baseUrl}/api/attendance/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: "2026-10-28" }),
      });
      assert.strictEqual(res.status, 401);
      const data = await res.json();
      assert.strictEqual(data.message, "Access denied. No token provided.");
      console.log("✓ Test 7: POST /api/attendance/save rejected without token (Status 401)");
    }

    // Test 8: Protected route rejected with MALFORMED token
    {
      const res = await fetch(`${baseUrl}/api/students`, {
        headers: { Authorization: "Bearer this-is-not-a-valid-token" },
      });
      assert.strictEqual(res.status, 401);
      const data = await res.json();
      assert.strictEqual(data.message, "Invalid or malformed token.");
      console.log("✓ Test 8: Request with malformed token rejected (Status 401)");
    }

    // Test 9: Protected route rejected with WRONG SECRET token
    {
      const wrongToken = jwt.sign({ userId: "123", email: "test@example.com" }, "wrong_secret_key");
      const res = await fetch(`${baseUrl}/api/students`, {
        headers: { Authorization: `Bearer ${wrongToken}` },
      });
      assert.strictEqual(res.status, 401);
      const data = await res.json();
      assert.strictEqual(data.message, "Invalid or malformed token.");
      console.log("✓ Test 9: Request with wrong secret token rejected (Status 401)");
    }

    // Test 10: Protected route rejected with EXPIRED token
    {
      const expiredToken = jwt.sign(
        { userId: "123", email: "test@example.com" },
        process.env.JWT_SECRET,
        { expiresIn: "-5s" }
      );
      const res = await fetch(`${baseUrl}/api/students`, {
        headers: { Authorization: `Bearer ${expiredToken}` },
      });
      assert.strictEqual(res.status, 401);
      const data = await res.json();
      assert.strictEqual(data.message, "Token has expired. Please log in again.");
      console.log("✓ Test 10: Request with expired token rejected (Status 401)");
    }

    // Test 11: Protected route ACCEPTED with VALID token
    {
      const validToken = jwt.sign(
        { userId: "670000000000000000000001", email: "admin@example.com", role: "admin" },
        process.env.JWT_SECRET,
        { expiresIn: "1h" }
      );
      const res = await fetch(`${baseUrl}/api/students`, {
        headers: { Authorization: `Bearer ${validToken}` },
      });
      // Auth passed: status is not 401
      assert.notStrictEqual(res.status, 401);
      console.log(`✓ Test 11: GET /api/students accepted with valid token (HTTP Status ${res.status})`);
    }

    // Test 12: Attendance routes ACCEPTED with VALID token
    {
      const validToken = jwt.sign(
        { userId: "670000000000000000000001", email: "admin@example.com", role: "admin" },
        process.env.JWT_SECRET,
        { expiresIn: "1h" }
      );
      const res = await fetch(`${baseUrl}/api/attendance`, {
        headers: { Authorization: `Bearer ${validToken}` },
      });
      assert.notStrictEqual(res.status, 401);
      console.log(`✓ Test 12: GET /api/attendance accepted with valid token (HTTP Status ${res.status})`);
    }

    // Test 13: Attendance date route ACCEPTED with VALID token
    {
      const validToken = jwt.sign(
        { userId: "670000000000000000000001", email: "admin@example.com", role: "admin" },
        process.env.JWT_SECRET,
        { expiresIn: "1h" }
      );
      const res = await fetch(`${baseUrl}/api/attendance/date/2026-10-28`, {
        headers: { Authorization: `Bearer ${validToken}` },
      });
      assert.notStrictEqual(res.status, 401);
      console.log(`✓ Test 13: GET /api/attendance/date/:date accepted with valid token (HTTP Status ${res.status})`);
    }

    console.log("\nALL 13 AUTOMATED BACKEND AUTH TESTS PASSED!");
  } finally {
    const mongoose = require("mongoose");
    await mongoose.disconnect().catch(() => {});
    server.close();
    process.exit(0);
  }
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
