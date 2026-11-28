# Phase 2E Step 5B — Test Runner Isolation & Connection Configuration Guide

**Document Version:** 1.1.0  
**Date:** 2026-11-21  
**Project Root:** `C:\Users\pc\Desktop\Student_Attendence_Management_System`  
**Target Environment:** Isolated Test Database (`student_attendance_test`)  
**Atlas User Security Status:** **VERIFIED & CONFINED (`readWrite@student_attendance_test`)**  
**Execution Mode:** STATIC CODE ANALYSIS & DOCUMENTATION ONLY (No Database Connections, No Test Execution)

---

## 1. Executive Summary & Security Baseline

The security configuration defect for `test_runner` on MongoDB Atlas has been resolved. The Atlas user is now strictly confined to:

```text
Database: student_attendance_test
Role:     readWrite
```

### Confirmed Two-Layer Defense-in-Depth Architecture:
1. **Server-Side Enforcement (Atlas RBAC):** MongoDB Atlas physically rejects any query, collection scan, or write targeting any database other than `student_attendance_test` (`MongoServerError: not authorized on <db> to execute command ...`). The active production database (`"test"`) and administrative databases (`"admin"`, `"config"`, `"local"`) are inaccessible to `test_runner`.
2. **Client-Side Enforcement ([`testGuard.cjs`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/tests/helpers/testGuard.cjs)):** Before any socket or Mongoose connection is initialized, `testGuard.cjs` strictly validates `process.env.TEST_MONGO_URI`. If the URI is missing, empty, malformed, or targets any database other than `student_attendance_test`, execution terminates immediately with exit code 1.

---

## 2. Static Code Verification: `testGuard.cjs` and `testEnv.cjs`

Static analysis confirms the client-side safety invariants:

### 2.1 [`tests/helpers/testGuard.cjs`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/tests/helpers/testGuard.cjs)
- **Approved Target Database:** Line 9 defines `REQUIRED_TEST_DB_NAME = "student_attendance_test"`.
- **Forbidden Database Names:** Lines 10–19 blocklist `"test"`, `"admin"`, `"local"`, `"config"`, `"student_attendance"`, `"studentattendance"`, `"production"`, and `"prod"`.
- **Database Extraction & Query Handling:** Lines 40–71 implement `extractDatabaseName()`:
  ```javascript
  const pathAndQuery = hostAndPath.substring(slashIndex + 1);
  const dbName = pathAndQuery.split("?")[0].split("#")[0].trim();
  ```
  This guarantees that connection query parameters (such as `retryWrites=true&w=majority&authSource=admin`) are safely stripped before database name evaluation, extracting exactly `student_attendance_test`.
- **Strict Target Enforcement:** Lines 125–129 fail closed if the extracted database name does not strictly equal `"student_attendance_test"`.
- **Production Environment Guard:** Lines 141–143 fail closed if `process.env.NODE_ENV === "production"`.

### 2.2 [`tests/helpers/testEnv.cjs`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/tests/helpers/testEnv.cjs)
- **Prohibition of Production Secrets:** Line 54 strictly forbids loading `backend/.env`.
- **Mandatory Guard Execution:** Line 75 executes `testGuard.enforceTestEnvironment()`.
- **Deterministic URI Assignment:** Lines 78–79 set `process.env.NODE_ENV = "test"` and unconditionally assign `process.env.MONGO_URI = process.env.TEST_MONGO_URI`.

---

## 3. How to Obtain the `test_runner` Connection String from Atlas

To obtain your cluster connection string safely without exposing credentials:

1. **Open MongoDB Cloud Console:**  
   Navigate to [https://cloud.mongodb.com](https://cloud.mongodb.com) and sign in.
2. **Access Cluster Connect Dialog:**  
   In the left sidebar, click **Database** (under Deployments).  
   On your cluster card (e.g., `Cluster0`), click the **Connect** button.
3. **Choose Connection Method:**  
   In the modal, select **Drivers** (Node.js).
4. **Copy the Connection String Template:**  
   Atlas will display a template similar to:
   ```text
   mongodb+srv://<DB_USERNAME>:<DB_PASSWORD>@<cluster-host>/?retryWrites=true&w=majority&appName=...
   ```
5. **Assemble the Safe Test URI:**
   Modify the template manually in your private scratchpad or terminal using these rules:
   - Replace `<db_username>` with **`test_runner`**.
   - Replace `<db_password>` with the password you configured for `test_runner`.
   - **CRITICAL:** Replace the empty database path `/?` with **`/student_attendance_test?`**.
   - **Authentication Database:** Atlas database users are defined in the `admin` authentication collection. Add `&authSource=admin` to ensure explicit SCRAM authentication against `admin`:
     ```text
     mongodb+srv://<DB_USERNAME>:<DB_PASSWORD>@<CLUSTER_HOST>/student_attendance_test?retryWrites=true&w=majority&authSource=admin
     ```

### URI Verification Checklist:
- [ ] Protocol: starts with `mongodb+srv://` (or `mongodb://`).
- [ ] User: explicitly `test_runner` (NEVER `jindalbhawna861_db_user`).
- [ ] Database Path: explicitly `/student_attendance_test`.
- [ ] No empty path: does NOT contain `/@` or `/?` or `/test`.
- [ ] Query Parameter: includes `authSource=admin`.

---

## 4. Secure Temporary PowerShell Configuration

> [!CAUTION]
> **DO NOT save this connection string in `backend/.env`, package scripts, or Git files.**  
> `TEST_MONGO_URI` must only exist in process memory for your current PowerShell session.

### Recommended Method: Masked Interactive Prompt
PowerShell records executed commands into a persistent command history file (`PSReadLine` history at `$env:APPDATA\Microsoft\Windows\PowerShell\PSReadLine\ConsoleHost_history.txt`). To prevent credentials from being logged to disk in plaintext, use `Read-Host -AsSecureString`:

Open a new PowerShell terminal in the project directory and run:

```powershell
# Step 1: Prompt securely for TEST_MONGO_URI (typing is masked on screen)
$secureUri = Read-Host -Prompt "Enter TEST_MONGO_URI" -AsSecureString

# Step 2: Convert to a process-level environment variable for this session only
$bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureUri)
$env:TEST_MONGO_URI = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
[System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
```

### Verification Without Leaking Credentials:
To verify that `$env:TEST_MONGO_URI` is correctly populated without exposing your password in terminal output or logs, run:

```powershell
if ($env:TEST_MONGO_URI) {
    # Mask password before printing
    $masked = $env:TEST_MONGO_URI -replace '(?<=://)[^:]+:[^@]+@', 'test_runner:***@'
    Write-Host "✔ TEST_MONGO_URI is configured:" -ForegroundColor Green
    Write-Host "  Target: $masked"
} else {
    Write-Host "❌ TEST_MONGO_URI is NOT set in this session." -ForegroundColor Red
}
```

**Expected Safe Output:**
```text
✔ TEST_MONGO_URI is configured:
  Target: mongodb+srv://<DB_USERNAME>:<DB_PASSWORD>@<cluster-host>/student_attendance_test?retryWrites=true&w=majority&authSource=admin
```

---

## 5. Ephemeral Session Lifecycle & Teardown

- **Session Isolation:** `$env:TEST_MONGO_URI` exists **only** in the specific PowerShell window where it was defined. Other terminal windows, system processes, and child shells cannot read it.
- **Automatic Destruction:** Closing the PowerShell terminal window automatically destroys the variable and all associated memory.
- **Manual Destruction:** To clear the environment variable immediately in the current window:
  ```powershell
  Remove-Item Env:\TEST_MONGO_URI
  ```

---

## 6. Safety Checklist & Current Boundaries

- [x] Confirmed Atlas user `test_runner` confined to `readWrite@student_attendance_test`.
- [x] Confirmed client-side `testGuard.cjs` rejects any non-`student_attendance_test` database.
- [x] Confirmed `extractDatabaseName()` supports `authSource=admin` cleanly.
- [x] Zero connections to MongoDB Atlas attempted.
- [x] Zero test executions or runtime imports performed.
- [x] Zero modifications to `backend/.env`.
- [x] Zero passwords or secrets read, printed, or recorded.
- [x] Stage 5 remains strictly un-initiated.

**Status:** Ready for Stage 5 authorization.
