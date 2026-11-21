# Automated Test Suite Directory (`tests/`)

Welcome to the centralized automated test directory for the **Student Attendance Management System**.

This directory houses all unit, integration, subsystem, and end-to-end regression test suites, organized by domain and implementation phase.

---

## 1. Directory Structure

```text
tests/
├── README.md                                  # Test suite documentation & execution guide (this file)
├── backend/
│   ├── auth/                                  # Authentication, RBAC, session management & admin user tests
│   │   ├── test_admin_user_management.cjs     # Admin user lifecycle, password resets, role promotions
│   │   ├── test_backend_auth.cjs              # JWT token issuance, verification, protected route 401 guards
│   │   ├── test_rbac_phase1.cjs               # Role-based endpoint authorization boundaries
│   │   ├── test_rbac_security.cjs             # Negative security tests (privilege escalation, token forgery)
│   │   └── test_teacher_login_fix.cjs         # Teacher credential verification and bcrypt hash validation
│   ├── phase-2a/                              # Academic hierarchy models & zero-data-loss validation
│   │   └── test_phase_2a.cjs                  # Sessions, Departments, ClassSections, Subjects, PeriodSlots
│   ├── phase-2b/                              # Timetable scheduling & academic hierarchy REST APIs
│   │   └── test_phase_2b_apis.cjs             # Slot conflicts, teacher allocation, class timetable APIs
│   ├── phase-2c/                              # Period-wise attendance marking engine
│   │   └── test_phase_2c_attendance.cjs       # Status transitions (Present/Absent/Late), duplicate prevention
│   ├── phase-2d/                              # Frontend integration contract & mock workflows
│   │   └── test_phase_2d_frontend_integration.cjs # API payload formats, date serializations, student views
│   └── phase-2e/                              # UI consolidation, CSV export & audit logging suites
│       ├── test_phase_2e_student_enrollment.cjs   # Student batch enrollment & identity linking
│       ├── test_phase_2e_step2_academic_ui.cjs    # Admin academic master management backend contracts
│       ├── test_phase_2e_step3_timetable.cjs      # Timetable manager conflict resolution
│       ├── test_phase_2e_step4_dashboard.cjs      # Role-based dashboard analytics metrics
│       ├── test_phase_2e_step5a_csv_export.cjs    # RFC 4180 CSV export & formula injection defenses
│       └── test_phase_2e_step5b_audit_logging.cjs # HMAC-SHA256 linear hash chain & OCC concurrency
├── frontend/                                  # Frontend component & client test suites (reserved)
├── integration/                               # Full end-to-end integration workflows across subsystems
│   └── test_e2e_flow.cjs                      # End-to-end user registration, scheduling, attendance & export
├── fixtures/                                  # Test data payloads, mocks, and golden vectors
└── helpers/                                   # Shared test bootstrap, path resolution & assertions
    └── testEnv.cjs                            # Central environment bootstrap & module path resolver
```

---

## 2. Test Category Descriptions & Purposes

| Category Path | Subsystem / Scope | Primary Assertions |
| :--- | :--- | :--- |
| **`backend/auth/`** | Authentication & RBAC | JWT signature validity, token expiration, password hashing (`bcrypt`), role-based gatekeeping (`admin`, `teacher`, `student`). |
| **`backend/phase-2a/`** | Academic Models | Schema validations, compound unique indexes, foreign key linkages, zero-data-loss integrity. |
| **`backend/phase-2b/`** | Timetable REST APIs | Conflict detection algorithms, overlapping slot rejections, weekly schedule generation. |
| **`backend/phase-2c/`** | Period Attendance Engine | Single-period attendance updates, bulk attendance submissions, status immutability. |
| **`backend/phase-2d/`** | Frontend Integration | JSON serialization compatibility, HTTP headers, CORS configuration, contract verification. |
| **`backend/phase-2e/`** | Step 1–5B Subsystems | Student enrollment, academic master UI, dashboards, CSV formula injection defense, cryptographic audit logging. |
| **`integration/`** | Multi-Subsystem E2E Flow | Cross-boundary user journey from provisioning to timetable assignment, attendance marking, and export. |
| **`helpers/`** | Test Harness Utilities | `testEnv.cjs` provides seamless `backend/node_modules` resolution and loads `backend/.env`. |

---

## 3. How to Execute Test Suites

All test suites can be executed either via `npm` from the `backend/` directory or directly via `node`:

### Using npm (from project root)
```bash
# Core Authentication & Security
npm --prefix backend run test                  # Basic backend auth
npm --prefix backend run test:rbac             # RBAC Phase 1
npm --prefix backend run test:security         # RBAC Security boundaries
npm --prefix backend run test:teacher-login    # Teacher login verification
npm --prefix backend run test:admin-users      # Admin user management

# Phase 2 Regression Suites
npm --prefix backend run test:phase2a          # Academic models
npm --prefix backend run test:phase2b          # Timetable & academic APIs
npm --prefix backend run test:phase2c          # Attendance engine
npm --prefix backend run test:phase2d          # Frontend integration
npm --prefix backend run test:phase2e-step1    # Student enrollment
npm --prefix backend run test:phase2e-step2    # Academic UI management
npm --prefix backend run test:phase2e-step3    # Timetable manager
npm --prefix backend run test:phase2e-step4    # Role-based dashboards
npm --prefix backend run test:phase2e-step5a   # CSV export engine
npm --prefix backend run test:phase2e-step5b   # Backend audit logging pipeline
npm --prefix backend run test:e2e              # End-to-end integration flow
```

### Direct Invocation via Node
```bash
node tests/backend/auth/test_backend_auth.cjs
node tests/backend/phase-2a/test_phase_2a.cjs
node tests/integration/test_e2e_flow.cjs
```

---

## 4. Environment & Database Safety Policy

> [!CAUTION]
> **DATABASE ISOLATION POLICY:**  
> Tests that perform database mutations **MUST NEVER BE RUN AGAINST THE PRODUCTION DATABASE**.

### Environment Configuration Requirements
In `backend/.env`, the following environment variables must be configured:
- `MONGO_URI`: Production connection string (e.g. `mongodb+srv://.../student_attendance`).
- `TEST_MONGO_URI`: Dedicated isolated test database URI (e.g. `mongodb://.../student_attendance_test`).
- `JWT_SECRET`: Secret key for signing test JWT tokens (minimum 32 characters).
- `AUDIT_HMAC_SECRET`: Secret key for signing HMAC-SHA256 audit log records (minimum 32 characters).

### Tests Requiring an Isolated Test Database
The following suites create, modify, or clean up test fixtures and **must strictly connect to `TEST_MONGO_URI`**:
1. `tests/backend/phase-2e/test_phase_2e_step5b_audit_logging.cjs` (Appends audit chain records)
2. `tests/backend/phase-2e/test_phase_2e_step5a_csv_export.cjs` (Creates export fixtures)
3. `tests/backend/phase-2e/test_phase_2e_step2_academic_ui.cjs` (Creates academic hierarchy nodes)
4. `tests/backend/phase-2e/test_phase_2e_step3_timetable.cjs` (Creates timetable slots)
5. `tests/backend/phase-2e/test_phase_2e_step4_dashboard.cjs` (Creates attendance records)
6. `tests/backend/phase-2e/test_phase_2e_student_enrollment.cjs` (Enrolls student test records)
7. `tests/backend/phase-2c/test_phase_2c_attendance.cjs` (Creates attendance records)
8. `tests/backend/phase-2b/test_phase_2b_apis.cjs` (Creates academic entities)
9. `tests/backend/phase-2a/test_phase_2a.cjs` (Performs schema validation writes)
10. `tests/backend/auth/test_admin_user_management.cjs` (Provisions and deletes test users)
11. `tests/integration/test_e2e_flow.cjs` (Full-lifecycle mutation test)

### Pure In-Memory / Read-Only Tests
- `backend/utils/csvHelper.js` unit tests (pure in-memory CSV formula escaping).
- `test_audit_v1_golden_vectors.cjs` (upcoming in Stage 1 — pure in-memory JSON HMAC verification).
- `test_audit_date_serialization.cjs` (upcoming in Stage 1 — pure in-memory Date serialization).

---

## 5. Protected Assets Invariant

Under no circumstances may any test suite delete or modify the following production database records:
- **Four Protected Orphan Academic Records:**
  - `6af700f7d9e2338691fb01d6` (AcademicSession)
  - `6af700f9d9e2338691fb01d7` (Department)
  - `6af700fad9e2338691fb01d8` (ClassSection)
  - `6af700fbd9e2338691fb01d9` (Subject)
- **Six Preserved Step 2 Fixtures:**
  - `6afdd269a0aca640a7c369b4`, `6afdd289a0aca640a7c369b9`, `6afdd28da0aca640a7c369bd`
  - `6afdd28ea0aca640a7c369c1`, `6afdd290a0aca640a7c369c5`, `6afdd295a0aca640a7c369c9`
- **Eight Legacy Attendance Records:** All must retain `isLegacy: true`.
- **40 Historical Audit Log Records:** Sequences 1–18 and 31–52 must remain intact.
