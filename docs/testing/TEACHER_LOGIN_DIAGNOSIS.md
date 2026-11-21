# 🔍 Teacher Account Login Failure Diagnosis

**Date**: November 10, 2026  
**Target Account**: Teacher (`Bhawna@geetauniversity.edu.in`)  
**Investigation Mode**: READ-ONLY (Zero database modifications made)  
**Status**: 🎯 **ROOT CAUSE CONFIRMED**

---

## 1. Executive Summary

An in-depth, read-only diagnostic investigation was performed on the MongoDB Atlas database and Express authentication routes.

The existing Teacher account for **Bhawna** exists in MongoDB Atlas, has **never been deleted or overwritten**, and retains its valid bcrypt password hash.

The login failure is caused by an **exact-case mismatch between Mongoose schema query casting and the legacy casing stored in MongoDB**:
1. In MongoDB Atlas, the email is stored with an uppercase `'B'`: `"Bhawna@geetauniversity.edu.in"`.
2. In `backend/models/User.js`, the schema recently added `lowercase: true`.
3. In `backend/routes/authRoutes.js`, the login handler normalizes the input email using `email.toLowerCase().trim()`, resulting in `"bhawna@geetauniversity.edu.in"`.
4. Mongoose executes an exact string search in MongoDB for `"bhawna@geetauniversity.edu.in"`.
5. Because MongoDB's default index comparison is **case-sensitive**, `"bhawna@geetauniversity.edu.in"` does **not** match `"Bhawna@geetauniversity.edu.in"`.
6. `User.findOne(...)` returns `null`.
7. The route immediately rejects the request with **HTTP 401: `"Invalid email or password"`** before the password comparison logic (`bcrypt.compare`) is ever reached.

---

## 2. Detailed Diagnostic Findings

### Point 1: Account Existence in MongoDB Atlas
- **Confirmed**: The Teacher account **exists** in the `users` collection.
- **Document ID**: `6aead6522ba99244d48751de`
- **Name**: `Bhawna`
- **Account State**: Active. The account was not overwritten, reset, or removed.

---

### Point 2: Stored Document Attributes
Direct inspection of the raw BSON document in MongoDB Atlas revealed:

```json
{
  "_id": "6aead6522ba99244d48751de",
  "name": "Bhawna",
  "email": "Bhawna@geetauniversity.edu.in",
  "role": "teacher",
  "isApproved": true,
  "password": "[60-character valid bcrypt hash ($2b$10$...)]",
  "updatedAt": "2026-11-04T12:52:20.303Z"
}
```

- **Exact Stored Email**: `"Bhawna@geetauniversity.edu.in"` (Capital `B`).
- **Role**: `"teacher"`.
- **isApproved Status**: Evaluates to `true` (approved).
- **Password Hash**: Present, valid 60-character bcrypt string starting with standard `$2a$` / `$2b$` identifier. The hash has not been corrupted or wiped.

---

### Point 3: Login Route Logic Breakdown
In `backend/routes/authRoutes.js`:

```javascript
// Lines 97-104:
const normalizedEmail = email.toLowerCase().trim();
const user = await User.findOne({ email: normalizedEmail });

if (!user) {
  return res.status(401).json({
    message: "Invalid email or password",
  });
}

const isPasswordCorrect = await bcrypt.compare(password, user.password);
```

#### What happens during execution:
1. User enters: `Bhawna@geetauniversity.edu.in` (or `bhawna@geetauniversity.edu.in`).
2. Line 97 converts the string to all lowercase: `"bhawna@geetauniversity.edu.in"`.
3. Line 98 executes: `User.findOne({ email: "bhawna@geetauniversity.edu.in" })`.
4. MongoDB Atlas evaluates the BSON equality:
   `"bhawna@geetauniversity.edu.in" === "Bhawna@geetauniversity.edu.in"` ➔ **`FALSE`**.
5. Result: `user = null`.
6. Line 100 triggers:
   `return res.status(401).json({ message: "Invalid email or password" })`.
7. **Line 107 (`bcrypt.compare`) is never reached.** Even if the user types the exact correct password, the server rejects them as a non-existent user.

---

### Point 4: Email Normalization Inconsistency Analysis
- **Current Code**: Both `POST /api/auth/register` and `POST /api/auth/login` currently apply `.toLowerCase().trim()`.
- **The Cause of the Bug**:
  - The teacher account `Bhawna@geetauniversity.edu.in` was created **before** `toLowerCase()` and `lowercase: true` were added to the codebase.
  - When originally inserted into MongoDB, Mongoose saved the email with verbatim casing: `"Bhawna@geetauniversity.edu.in"`.
  - When `lowercase: true` was subsequently added to `User.js`, Mongoose automatically began casting **all query parameters** on the `email` field to lowercase before sending them to the database.
  - Therefore, even if an administrator searches for `User.findOne({ email: "Bhawna@geetauniversity.edu.in" })`, Mongoose casts it to `"bhawna@..."` before query dispatch, making it **impossible** for standard Mongoose queries to find the legacy record.

#### Empirical Verification:
We executed three test queries in read-only mode directly against MongoDB Atlas:
1. `User.findOne({ email: "bhawna@geetauniversity.edu.in" })` ➔ **NOT FOUND (NULL)**
2. `User.findOne({ email: "Bhawna@geetauniversity.edu.in" })` ➔ **NOT FOUND (NULL)** (Mongoose cast it to lowercase)
3. `User.findOne({ email: new RegExp('^bhawna@geetauniversity.edu.in$', 'i') })` ➔ **FOUND! (`Bhawna`, ID: `6aead6522ba99244d48751de`)**

---

### Point 5: Impact of Recent Admin Account Creation
Inspection of all user records in MongoDB Atlas:
1. `Amit Sharma` (`amit@example.com`) – `role: "teacher"`
2. `Amit shah` (`amitshah@example.com`) – `role: "teacher"`
3. `Bhawna` (`Bhawna@geetauniversity.edu.in`) – `role: "teacher"` (Created prior to normalization)
4. `Campus Administrator` (`bhawna@gmail.com`) – `role: "admin"` (Created recently: `2026-11-10T10:27:40Z`)

- The creation of `bhawna@gmail.com` created a **new independent document** with `_id: 6af2f19c08b2c48f6618feea`.
- It did **not** delete, overwrite, or mutate the teacher document `Bhawna@geetauniversity.edu.in`.
- The two accounts are separate entities under different email domains (`geetauniversity.edu.in` vs `gmail.com`).

---

### Point 6: Backend Log Behavior
- Because the lookup returns `null`, the route executes `return res.status(401).json({ message: "Invalid email or password" })`.
- This is an intentional client-side authentication failure response, so it does not throw an error into the `catch` block.
- The backend server simply returns `401 Unauthorized` without a stack trace, and the frontend displays the red error banner: `"Invalid email or password."`.

---

## 3. Comparison of User Records in Database

| User Name | Stored Email in MongoDB | Role | Casing Type | Query Matches `toLowerCase()`? |
| :--- | :--- | :---: | :---: | :---: |
| **Amit Sharma** | `amit@example.com` | `teacher` | Lowercase | ✅ Yes |
| **Amit shah** | `amitshah@example.com` | `teacher` | Lowercase | ✅ Yes |
| **Bhawna** | `Bhawna@geetauniversity.edu.in` | `teacher` | **Mixed Case (Capital B)** | ❌ **No (Fails exact match)** |
| **Campus Admin** | `bhawna@gmail.com` | `admin` | Lowercase | ✅ Yes |

---

## 4. Recommended Fixes

To restore login access for `Bhawna@geetauniversity.edu.in` safely without risking data loss or resetting passwords, two complementary steps are recommended:

### Step 1: Code-Level Fix in `backend/routes/authRoutes.js` (Zero Risk, Immediate)
Update the login lookup in `backend/routes/authRoutes.js` to perform a **case-insensitive regex query** instead of an exact-match query:

```javascript
// BEFORE:
const normalizedEmail = email.toLowerCase().trim();
const user = await User.findOne({ email: normalizedEmail });

// AFTER (Case-Insensitive Safe Match):
const normalizedEmail = email.toLowerCase().trim();
const escapedEmail = normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const user = await User.findOne({
  email: new RegExp(`^${escapedEmail}$`, "i"),
});
```

#### Why this is the safest approach:
1. **Zero Database Risk**: Does not alter, update, or touch any MongoDB documents.
2. **Instant Restoration**: `Bhawna@geetauniversity.edu.in` will be able to log in immediately with her existing password.
3. **Future-Proof**: Protects against any user entering unexpected capitalization on any login form.
4. **No Password Reset Required**: Her existing bcrypt password hash remains 100% valid.

---

### Step 2: Database Migration for Legacy Email Casing (Optional / Clean-up)
After Step 1 is in place, an administrator can run a safe, one-time script to normalize the stored email string in MongoDB to lowercase:

```javascript
await mongoose.connection.db.collection("users").updateOne(
  { _id: new ObjectId("6aead6522ba99244d48751de") },
  { $set: { email: "bhawna@geetauniversity.edu.in" } }
);
```

---

## 5. Summary & Conclusion

- **The Teacher account is safe and intact.**
- **The password has not been lost or reset.**
- **The login failure is caused solely by MongoDB's case-sensitive comparison of `"bhawna@..."` against the legacy stored `"Bhawna@..."`.**
- Applying the case-insensitive regex query in `authRoutes.js` will immediately resolve the login failure with zero risk to database integrity.
