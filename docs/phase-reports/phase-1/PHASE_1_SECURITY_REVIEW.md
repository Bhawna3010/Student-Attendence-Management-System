# 🔒 Phase 1: RBAC Security Review & Hardening Report

**Audit Date**: November 10, 2026  
**Auditor**: Antigravity Security Agent  
**Target**: Role-Based Authentication & Authorization (RBAC) System  
**Scope**: Full-stack security audit, existing database verification, authorization enforcement, IDOR assessment, and vulnerability remediation.  
**Verdict**: ✅ **PHASE 1 SECURED & STABILIZED (Safe to proceed with administrative approval)**

---

## 1. Executive Summary

A comprehensive, ground-up security review of the Phase 1 Role-Based Access Control (RBAC) implementation was conducted. The codebase, API endpoints, database schemas, and migration mechanisms were evaluated against potential privilege escalation, Insecure Direct Object References (IDOR), unauthorized data modification, command-line credential leakage, and unapproved teacher access.

All critical vulnerabilities identified during this review have been remediated on the backend, verified with automated security tests, and documented. **No existing database records (users, students, or historical attendance) were deleted or modified.**

---

## 2. Security Issues Discovered & Remediations Applied

| # | Vulnerability / Issue | Severity | Status | Technical Root Cause & Remediation |
| :-: | :--- | :---: | :---: | :--- |
| **1** | **Unrestricted Public Teacher Registration** | 🔴 High | **FIXED** | **Issue**: Any anonymous user could submit `role: "teacher"` via public `POST /api/auth/register` and immediately gain faculty permissions.<br>**Fix**: Added `isApproved` flag to `User` schema. Publicly registered teachers default to `isApproved: false`. Unapproved teachers are blocked at login (HTTP 403) and middleware. Created `PUT /api/admin/users/:id/approve` for administrator approval. Existing legacy users default to approved. |
| **2** | **CLI Password Exposure in Shell History & Process Lists** | 🔴 High | **FIXED** | **Issue**: `provision_admin.cjs` accepted passwords via command-line arguments (`--create <name> <email> <password>`), leaking them in shell history files and system process tables (`ps`).<br>**Fix**: Refactored `provision_admin.cjs` to support interactive, masked password entry via `readline` (no passwords on CLI arguments). |
| **3** | **Unrestricted Student Roster Modification by Faculty** | 🟡 Medium | **FIXED** | **Issue**: Teachers were previously authorized to create (`POST /api/students/add`) and update (`PUT /api/students/:id`) college-wide student records without class-level assignment restrictions.<br>**Fix**: Restricted student creation and updating strictly to `authorize("admin")`. Teachers retain read-only roster viewing (`GET /api/students`) for taking attendance. |
| **4** | **Absence of Admin Account in Database** | 🟡 Medium | **VERIFIED / PENDING APPROVAL** | **Inspection**: Database inspection revealed that 0 administrative accounts currently exist in MongoDB. All 3 legacy users (`Amit Sharma`, `Amit shah`, `Bhawna`) have `role: "teacher"`.<br>**Status**: In accordance with strict security instructions, **no user was promoted automatically**. Documented the exact manual CLI command for the institution administrator to promote an existing user or create a new admin. |
| **5** | **Loose Email-Based Coupling Between User and Student** | 🟡 Medium | **DOCUMENTED** | **Inspection**: User accounts link to Student records via `email` match (`Student.findOne({ email: req.user.email })`).<br>**Analysis**: While current endpoints prevent IDOR by strictly referencing the verified JWT email (ignoring client-supplied query/body IDs), lack of a foreign key `userId: ObjectId` reference on `Student` and absence of email ownership verification (OTP) represents a dependency to be resolved in Phase 2/3. |
| **6** | **Lack of Academic Assignment Granularity** | ℹ️ Architecture | **DOCUMENTED** | **Inspection**: Models for Department, Course, Section, Subject, Timetable, and Teacher Assignment do not exist yet in Phase 1.<br>**Mitigation**: Teachers are restricted from modifying student rosters, unapproved teachers are locked out, and class-specific attendance filtering is explicitly documented as pending Phase 4. |

---

## 3. Database State & Existing User Verification

A direct inspection of the live MongoDB Atlas cluster was performed:

### A. Current User Roster in MongoDB
```json
[
  {
    "_id": "6ae1c00be7e4fc2bbdb0cc12",
    "name": "Amit Sharma",
    "email": "amit@example.com",
    "role": "teacher"
  },
  {
    "_id": "6ae1c0b0e7e4fc2bbdb0cc13",
    "name": "Amit shah",
    "email": "amitshah@example.com",
    "role": "teacher"
  },
  {
    "_id": "6aead6522ba99244d48751de",
    "name": "Bhawna",
    "email": "Bhawna@geetauniversity.edu.in",
    "role": "teacher"
  }
]
```

### B. Audit Findings Regarding User Roles
1. **Why Existing Users Were Assigned Teacher Role**:
   Prior to Phase 1, the baseline application had only one operational mode: managing students, recording attendance, and viewing reports. When RBAC was introduced, assigning `role: "teacher"` preserved their ability to access the existing student roster and attendance features without being blocked.
2. **Admin Account Status**:
   - Total registered users: **3**
   - Active administrators: **0**
   - **No administrative account exists in the database.**
3. **Preservation Commitment**:
   - Zero existing users were promoted, demoted, or modified during this review.
   - Zero student records were modified or deleted (`Rahul Sharma`, Roll No `101` preserved).
   - All 8 historical attendance records remain intact.

---

## 4. API Endpoints Security Matrix

| Endpoint | Method | Required Role | Approval Required? | Security Enforcement Details |
| :--- | :---: | :---: | :---: | :--- |
| `/api/auth/register` | `POST` | Public | N/A | Strictly rejects `role: "admin"` (HTTP 400). Defaults to `student`. If `teacher` is requested, account is saved with `isApproved: false`. |
| `/api/auth/login` | `POST` | Public | Yes for Teachers | Authenticates credentials with bcrypt. Returns HTTP 403 if `role === "teacher" && isApproved === false`. Returns JWT with embedded `role`. |
| `/api/auth/me` | `GET` | All | N/A | Returns authenticated user profile (`id`, `name`, `email`, `role`, `isApproved`). |
| `/api/students/profile/me` | `GET` | `student`, `teacher`, `admin` | N/A | **IDOR Immune**: Uses `req.user.email` from verified JWT. Ignores all query parameters and body inputs. |
| `/api/students` | `GET` | `admin`, `teacher` | Yes (Approved) | Roster viewing for faculty attendance marking. Denied to students (HTTP 403). |
| `/api/students/add` | `POST` | `admin` | N/A | **Restricted to Admin**: Teachers cannot add students to the institutional database. |
| `/api/students/:id` | `PUT` | `admin` | N/A | **Restricted to Admin**: Teachers cannot modify official student records. |
| `/api/students/:id` | `DELETE` | `admin` | N/A | **Strictly Admin**: Teachers and students denied with HTTP 403 Forbidden. |
| `/api/attendance/my-attendance`| `GET` | `student`, `teacher`, `admin` | N/A | **IDOR Immune**: Uses `req.user.email` to locate Student profile and personal attendance. Ignores client-supplied IDs. |
| `/api/attendance/save` | `POST` | `admin`, `teacher` | Yes (Approved) | Upserts daily attendance status. Denied to students (HTTP 403). |
| `/api/attendance/date/:date` | `GET` | `admin`, `teacher` | Yes (Approved) | Fetches class attendance for a specific date. Denied to students (HTTP 403). |
| `/api/attendance` | `GET` | `admin`, `teacher` | Yes (Approved) | Full attendance records. Denied to students (HTTP 403). |
| `/api/admin/users` | `GET` | `admin` | N/A | Lists all users with roles and `isApproved` status. |
| `/api/admin/users/:id/role` | `PUT` | `admin` | N/A | Updates a user's role. Enforces **Last-Admin Protection** (sole admin cannot demote self). |
| `/api/admin/users/:id/approve` | `PUT` | `admin` | N/A | Approves a pending teacher account (`isApproved = true`). |

---

## 5. Student Data Isolation & IDOR Verification

### How User Accounts Link to Student Records
Currently, the linkage is email-based:
```javascript
const student = await Student.findOne({ email: req.user.email });
```

### IDOR Audit Assessment
- **Manipulating Query Parameters**: Tested requests such as `GET /api/students/profile/me?studentId=<victim_id>&email=<victim_email>`. The server completely ignores query parameters and strictly queries `{ email: req.user.email }` extracted from the cryptographically verified JWT token. The test verified that the caller's own profile is returned, not the victim's.
- **Manipulating Attendance Queries**: Tested `GET /api/attendance/my-attendance?studentId=<victim_id>`. The server ignores the parameter and queries records solely for the resolved authenticated student ID.
- **Direct Record Tampering**: Students attempting `PUT /api/students/:id`, `DELETE /api/students/:id`, or `POST /api/attendance/save` receive **HTTP 403 Forbidden**.

### Recommended Enhancement for Phase 2/3
To eliminate reliance on email string matching:
1. Add `userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" }` to `Student.js`.
2. Implement email ownership verification (OTP or activation link) during public registration to ensure an attacker cannot register a user account matching an existing student's email before the legitimate student does.

---

## 6. Secure Administrator Provisioning

The provisioning script `backend/scripts/provision_admin.cjs` was audited and hardened:

### Vulnerability Identified & Fixed
- **Old Behavior**: Passwords passed via CLI flag `--create <name> <email> <password>`. This exposed passwords in `ps` process lists and PowerShell/Bash command history.
- **Hardened Behavior**:
  - The script now prompts for the password **interactively using Node.js `readline` with masked (`*`) input**.
  - No passwords appear in the terminal command line or shell history.
  - Supports non-interactive environment variables (`INITIAL_ADMIN_NAME`, `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD`) for automated cloud deployment.

### Instructions for the Institution Administrator to Provision the First Admin:

#### Option A: Promote an Existing Verified User (Recommended)
Promoting an existing verified account avoids handling plaintext passwords:
```bash
node backend/scripts/provision_admin.cjs --promote Bhawna@geetauniversity.edu.in
```

#### Option B: Interactively Create a New Administrator
```bash
node backend/scripts/provision_admin.cjs --create "Campus Administrator" "admin@institution.edu"
```
*(The tool will prompt for the password interactively with masked input).*

---

## 7. Automated Security Test Results

A comprehensive automated test suite `tests/backend/auth/test_rbac_security.cjs` was authored and executed against the live application and database:

```
=================================================
   PHASE 1: RBAC COMPREHENSIVE SECURITY AUDIT    
=================================================

[1/12] Testing Public Registration Admin Block...
  ✓ PASS: Public admin self-registration strictly rejected (HTTP 400).

[2/12] Testing Teacher Approval Workflow (Lockout on Register)...
  ✓ PASS: Unapproved teacher login locked out with HTTP 403 Forbidden.

[3/12] Testing Admin Privileges & Teacher Approval Endpoint...
  ✓ PASS: Admin approved teacher; approved teacher successfully obtained JWT token.

[4/12] Testing Student Self-Registration (Active by Default)...
  ✓ PASS: Student registered and logged in successfully.

[5/12] Testing Student Data Isolation & IDOR Immunity...
  ✓ PASS: Student endpoints immune to IDOR tampering (query/body params safely ignored).

[6/12] Testing Student Privilege Boundaries (HTTP 403)...
  ✓ PASS: All 8 privileged endpoints strictly denied to student (HTTP 403).

[7/12] Testing Teacher Authorization Restrictions (HTTP 403)...
  ✓ PASS: Teacher restricted from student creation/modification/deletion and admin tools.

[8/12] Testing Teacher Allowed Operations...
  ✓ PASS: Teacher successfully viewed roster, marked attendance, and fetched reports.

[9/12] Testing Admin Full Privileges...
  ✓ PASS: Admin possessed full create, update, and delete access on students.

[10/12] Testing Last-Admin Protection...
  ✓ PASS: Sole administrator demotion strictly prohibited (HTTP 400).

[11/12] Testing Token Validation Boundaries (HTTP 401)...
  ✓ PASS: Missing, malformed, and expired tokens all rejected with HTTP 401.

[12/12] Testing Legacy User Regression Safety...
  ✓ PASS: Existing user (amit@example.com) verified intact with role 'teacher'.

=================================================
   ALL 12 RBAC SECURITY TESTS PASSED (100%)!     
=================================================
```

### Full Regression & Build Verification
1. **Security Audit Suite (`node tests/backend/auth/test_rbac_security.cjs`)**: **12 / 12 Passed (100%)**.
2. **Backend Authentication Suite (`node tests/backend/auth/test_backend_auth.cjs`)**: **13 / 13 Passed (100%)**.
3. **End-to-End User Flow Suite (`node tests/integration/test_e2e_flow.cjs`)**: **10 / 10 Passed (100%)**.
4. **Frontend Code Quality (`oxlint`)**: **Passed** (0 errors, 0 warnings across 11 files).
5. **Frontend Production Build (`vite build`)**: **Passed** in 944ms (`dist/` generated cleanly).
6. **Database Integrity Verification**: All 3 users, 1 student, and 8 attendance records confirmed intact.

---

## 8. Frontend Review & Route Guard Alignment

1. **Alignment with Backend Rules**:
   - The frontend `Students.jsx` now renders the "+ Add Student" and Edit/Delete action buttons exclusively for `isAdmin`.
   - Teachers visiting `/students` see a clean **"👁️ View Only"** indicator, matching backend authorization.
   - If an unauthorized user attempts to trigger student deletion, the action is blocked client-side and rejected with HTTP 403 backend-side.
2. **Navigation Visibility**:
   - Students see only `🏠 My Attendance` in the sidebar. Unauthorized routes (`Students`, `Attendance`, `Reports`) are hidden.
   - Teachers and Admins see all 4 operational navigation links.
3. **Direct URL Protection (`ProtectedRoute.jsx`)**:
   - Navigating directly to `/students`, `/attendance`, or `/reports` while logged in as a student triggers `ProtectedRoute`, immediately bouncing the user back to `/dashboard`.
   - Unauthenticated requests bounce to `/` (Login).
4. **Error Handling**:
   - Unapproved teacher login attempts receive the exact backend rejection notice: `"Your teacher account is pending administrator approval. Please contact the administrator."`.

---

## 9. Remaining Architectural Limitations & Phase 2/3/4 Dependencies

1. **Teacher Assignment to Classes/Subjects (Phase 4 Dependency)**:
   - In real-world colleges, a faculty member teaches specific subjects (e.g., CS301 Database Systems to Section A).
   - Because `Subject`, `Department`, `Section`, and `Timetable` schemas do not exist yet, teachers currently have access to mark attendance for any active student in the institution.
   - **Mitigation in Phase 1**: Unapproved teachers are locked out, and student roster creation/modification is restricted to administrators. Full period-wise and subject-wise assignment filtering will be implemented in Phase 4.
2. **Direct Relational User-to-Student Foreign Key (Phase 2/3 Dependency)**:
   - Linking via email string works and is protected against IDOR, but should be converted to an explicit `userId: ObjectId` reference on `Student` once student onboarding workflows are formalized.
3. **Bulk Attendance Endpoint (Phase 2 Dependency)**:
   - Saving attendance on the frontend currently iterates sequentially over each student. This will be replaced with atomic `POST /api/attendance/bulk-save` in Phase 2.

---

## 10. Files Created and Modified

| File | Status | Description |
| :--- | :--- | :--- |
| `backend/models/User.js` | Modified | Added `isApproved` attribute (default `false` for public teachers, `true` for students/admins). |
| `backend/routes/authRoutes.js` | Modified | Enforces `isApproved: false` on teacher registration; blocks login for unapproved teachers (HTTP 403). |
| `backend/middleware/authorize.js` | Modified | Checks active `isApproved` status from database to prevent revoked/unapproved teacher access. |
| `backend/routes/studentRoutes.js` | Modified | Hardened `POST /add` and `PUT /:id` to `authorize("admin")`. Verified IDOR immunity on `/profile/me`. |
| `backend/routes/adminRoutes.js` | Modified | Added `PUT /users/:id/approve` endpoint; returns `isApproved` in user list. |
| `backend/scripts/provision_admin.cjs` | Modified | Replaced CLI password args with secure, masked interactive prompt via `readline`. |
| `tests/backend/auth/test_rbac_security.cjs` | Created | 12-test automated security suite covering approvals, IDOR, restrictions, and regressions. |
| `frontend/src/pages/Students/Students.jsx` | Modified | "+ Add Student" and Edit/Delete buttons conditionally rendered only for `admin`; "View Only" for teachers. |
| `PHASE_1_SECURITY_REVIEW.md` | Created | This comprehensive audit and security review document. |

---

## 11. Final Verdict: Ready to Proceed

Phase 1 (Role-Based Access Control) is now **hardened, verified, and safe**.  
- **Action Required by Administrator**: Execute `node backend/scripts/provision_admin.cjs --promote <email>` to assign the institution's primary administrator account.
- **System Readiness**: The system is fully prepared to proceed to **Phase 2 (Data Integrity, Bulk Attendance API & Real-World Analytics)**.
