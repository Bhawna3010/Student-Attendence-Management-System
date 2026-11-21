# Student Attendance Management System — Project File & Documentation Workflow

**Document Version:** 1.0.0  
**Status:** ACTIVE / CANONICAL  
**Last Updated:** 2026-11-21  
**Applies To:** All Engineers, Autonomous Agents, and QA Reviewers  

---

## 1. Purpose & Core Principles

This workflow document establishes the mandatory standards for file organization, code management, documentation lifecycle, testing safety, and Git hygiene for the **Student Attendance Management System**.

The engineering principles governing this repository are:
1. **Single Source of Truth:** Every domain concept, architectural design, and status metric has exactly one canonical location. No competing or duplicate files are permitted.
2. **Fail-Closed Safety:** Test execution, database migrations, and deployment operations must fail closed to protect live data, append-only audit logs, and historical fixtures.
3. **Auditability & Provenance:** Every state change, bug fix, and feature delivery must produce one immutable implementation report linked to reproducible test evidence.
4. **Clean Root Hygiene:** The project root is reserved exclusively for primary workspace configuration and top-level entry points. No ad-hoc scripts or exploratory files may reside in the root.

---

## 2. Directory Structure & Folder Responsibilities

```text
Student_Attendence_Management_System/
├── backend/                       # Express / Node.js application server & domain logic
│   ├── config/                    # Database connection, environment loaders
│   ├── controllers/               # HTTP request handlers & business logic
│   ├── middleware/                # Auth, RBAC, error handling, rate limiting
│   ├── models/                    # Mongoose schemas & audit models
│   ├── routes/                    # Express REST route definitions
│   ├── scripts/                   # Production ops (migrations, seeds, db backup)
│   ├── utils/                     # Shared utilities (auditLogger, hash canonicalizer)
│   ├── server.js                  # Application server entry point
│   └── package.json               # Backend dependencies & test scripts
├── frontend/                      # React / Vite client application
│   ├── public/                    # Static web assets
│   ├── src/                       # Frontend source code (components, pages, context)
│   ├── vite.config.js             # Vite build configuration
│   └── package.json               # Frontend dependencies & build scripts
├── tests/                         # Dedicated, isolated test suites & helpers
│   ├── backend/                   # Backend unit, route, and subsystem tests
│   │   ├── auth/                  # RBAC, login, and user management tests
│   │   ├── phase-2a/              # Academic hierarchy tests
│   │   ├── phase-2b/              # Timetable & scheduling API tests
│   │   ├── phase-2c/              # Period-wise attendance engine tests
│   │   ├── phase-2d/              # Integration & frontend-contract tests
│   │   └── phase-2e/              # Step 1–5 subsystems & audit logging tests
│   ├── frontend/                  # Component and client-side unit tests
│   ├── integration/               # Multi-service & end-to-end integration workflows
│   ├── helpers/                   # Test environment bridge, isolation guards, mocks
│   └── fixtures/                  # Read-only test fixtures (never overwrite live data)
├── docs/                          # Central documentation repository
│   ├── README.md                  # Central documentation index
│   ├── PROJECT_WORKFLOW.md        # This workflow policy document
│   ├── architecture/              # Living system designs, entity specs, schemas
│   ├── implementation/            # Deployment runbooks, operational manuals
│   ├── phase-reports/             # Immutable completion reports by project phase
│   ├── plans/                     # Active engineering specifications & roadmap
│   ├── audits/                    # Security reviews, audit-chain investigations
│   ├── testing/                   # QA diagnostic reports, test isolation post-mortems
│   ├── database/                  # Schema dictionaries, backup runbooks, index specs
│   └── archive/                   # Superseded plans and historical drafts
├── scratch/                       # Temporary workspace scratch space (GITIGNORED)
├── README.md                      # Repository landing page
└── .gitignore                     # Git ignore rules
```

### Approved Folder Responsibilities

| Directory | Scope & Responsibilities | Prohibited Contents |
| :--- | :--- | :--- |
| **`backend/`** | Production server code, controllers, models, routes, operational scripts, middleware, utilities. | Test files (`*.test.js`, `test_*.cjs`), ad-hoc scratch scripts, documentation dumps. |
| **`frontend/`** | React components, UI pages, state context, client API services, style sheets, build configs. | Backend code, test files, temporary mock files, documentation dumps. |
| **`tests/`** | All executable test files, test fixtures, test helpers, and test isolation modules. | Production server logic, production `.env` files, permanent production assets. |
| **`docs/`** | Architectural blueprints, operational runbooks, milestone reports, security audits, test diagnostics. | Executable code, binary assets, temporary notes, duplicate reports. |
| **`backend/scripts/`**| Documented, approved operational scripts (migrations, initial admin seed, database backup). | Exploratory diagnostic scripts, temporary test helpers, unverified repair scripts. |
| **`scratch/`** | Temporary scratch scripts, scratch data, intermediate investigation files. Must be gitignored. | Committed production code, persistent documentation, credentials. |

---

## 3. Rules for Creating New Files

To maintain repository cleanlines and traceability:

1. **New Backend Features:**  
   - Models belong in `backend/models/<ModelName>.js`.
   - Business logic belongs in `backend/controllers/<entity>Controller.js`.
   - Routes belong in `backend/routes/<entity>Routes.js`.
   - Reusable utilities belong in `backend/utils/<utilName>.js`.
2. **New Frontend Features:**  
   - Reusable UI elements belong in `frontend/src/components/<ComponentName>.jsx`.
   - View pages belong in `frontend/src/pages/<PageName>.jsx`.
   - API client calls belong in `frontend/src/services/<serviceName>.js`.
3. **New Test Files:**  
   - Must be created under `tests/` in the category matching the target (`tests/backend/<category>/`, `tests/frontend/`, or `tests/integration/`).
   - Must import `tests/helpers/testEnv.cjs` (or future `testGuard.js`) before executing database calls.
   - Must register an npm script in `backend/package.json` pointing to `../tests/...`.
4. **New Documentation:**  
   - Every new document must fit into one of the designated subdirectories in `docs/` (`architecture/`, `implementation/`, `phase-reports/`, `plans/`, `audits/`, `testing/`, `database/`, `archive/`).
   - Never create Markdown files in the repository root (except root `README.md`).

---

## 4. Documentation Lifecycle & Proliferation Prevention

To prevent documentation bloat and conflicting documentation:

### Rule 1: No Duplicate Plans
- There is only **one active plan** for a given milestone.
- If an active plan requires revisions (e.g. from V2.0 to V2.1 to V2.2):
  - Superseded versions must be moved to `docs/archive/`.
  - The latest approved version remains in `docs/plans/<phase>/`.
  - Never create side-by-side active plans for the same milestone.

### Rule 2: Exactly One Implementation Report per Completed Feature
- Once a feature or phase milestone is completed, verified, and passes all tests, exactly **one** implementation report must be created in `docs/phase-reports/<phase>/`.
- Format: `<FEATURE_OR_STEP>_IMPLEMENTATION_REPORT.md` (e.g., `PHASE_2E_STEP_5B_IMPLEMENTATION_REPORT.md`).
- This report is the definitive record of what was implemented, what files changed, what tests passed, and what safety checks were confirmed.
- Once created, this report is **immutable**. It must not be edited retroactively to represent subsequent work.

### Rule 3: Separate Security Audits and Approvals
- Security audits, root-cause investigations, and independent architecture reviews must be kept distinct from implementation reports.
- Location: `docs/audits/<phase>/`.
- Purpose: Independent checks-and-balances. An implementation report documents what the developer built; an audit report provides independent verification of compliance and safety.

### Rule 4: Handling Diagnostic & Investigation Scripts
- Any diagnostic or forensic scripts used during investigations must be created in `scratch/` or `<appDataDir>/brain/<conversation-id>/scratch/`.
- Once the findings are documented in an audit or diagnostic report, the temporary scratch script must be deleted.
- Never commit one-off diagnostic scripts into `backend/` or `tests/`.

### Rule 5: Preservation of Historical Data and Protected Assets
- Never delete or modify:
  1. The 4 protected orphan records (`6af700f7...`, `6af700f9...`, `6af700fa...`, `6af700fb...`).
  2. The 6 preserved Step 2 academic fixtures (`6afdd269...`, `6afdd289...`, etc.).
  3. The 8 legacy attendance records (`isLegacy: true`).
  4. The 40 existing live audit records (`lastSequence: 52`).
- Never delete or overwrite historical phase reports in `docs/phase-reports/`.

---

## 5. Naming Conventions

All repository assets must adhere to strict casing and naming standards:

| Asset Type | Convention | Example |
| :--- | :--- | :--- |
| **Documentation Files** | `UPPER_SNAKE_CASE.md` | `PROJECT_WORKFLOW.md`, `DEPLOYMENT_GUIDE.md` |
| **Documentation Folders** | `kebab-case` | `phase-reports`, `phase-2e`, `architecture` |
| **Backend JS Files** | `camelCase.js` or `kebab-case.js` | `server.js`, `auditLogger.js`, `authMiddleware.js` |
| **Mongoose Models** | `PascalCase.js` | `User.js`, `Attendance.js`, `AuditLog.js` |
| **Backend Test Files** | `test_<category>_<name>.cjs` | `test_rbac_phase1.cjs`, `test_phase_2c_attendance.cjs` |
| **React Components** | `PascalCase.jsx` | `AttendanceTable.jsx`, `TimetableGrid.jsx` |
| **Frontend Utilities/Hooks** | `camelCase.js` | `useAuth.js`, `formatDate.js` |
| **Operational Scripts** | `snake_case.cjs` | `migrate_user_roles.cjs`, `backup_db.cjs` |

---

## 6. Standard Task Completion Statuses

Every task, milestone, or verification step must conclude with one of three explicit, unambiguous statuses:

### 1. `PASS`
- **Definition:** All functional requirements have been met.
- **Verification:** 100% of required automated tests passed.
- **Safety:** Static AST checks passed; zero regressions against existing fixtures, orphan records, or audit logs.
- **Documentation:** Implementation report written and verified.
- **Next Action:** Safe to commit, push, and advance to next planned stage.

### 2. `FAIL`
- **Definition:** Execution produced an error, unmet requirement, test regression, or security violation.
- **Verification:** One or more assertions, builds, or checks failed.
- **Safety Action:** Immediate halt. Rollback any intermediate writes or unverified code edits.
- **Documentation:** Log the exact failure in a diagnostic report (`docs/testing/` or `docs/audits/`).
- **Next Action:** Resolve root cause before re-running.

### 3. `BLOCKED`
- **Definition:** Work cannot proceed due to an unmet prerequisite, missing credential, external dependency, or triggered safety gate.
- **Verification:** Guard triggered (e.g., fail-closed test guard, missing `TEST_MONGO_URI`, pending architectural review).
- **Safety Action:** Strict stop. Zero writes, zero tests against live databases, zero code modifications.
- **Documentation:** State the exact blocker, responsible stakeholder, and remediation prerequisite.
- **Next Action:** Await explicit user authorization or resolution of the blocking condition.

---

## 7. Git Checkpoint & Quality Gate Protocol

To maintain repository integrity and clean deployment histories, all Git operations must follow this protocol:

### Step 1: Pre-Commit Safety Checks
Before staging files:
1. Run static AST compilation:
   ```bash
   node --check <modified_file>
   ```
2. Verify zero sensitive data is staged:
   - No `.env` files.
   - No HMAC secret values or JWT private keys.
   - No MongoDB connection strings containing passwords.
3. Verify only intended files are touched (`git status`).

### Step 2: Semantic Commit Formatting
All commit messages must use standard semantic prefixes:
- `feat:` New application feature or capability.
- `fix:` Bug fix or security remediation.
- `docs:` Documentation, architecture blueprints, or reports.
- `test:` Test file additions, fixture updates, or harness improvements.
- `refactor:` Code reorganization without behavioral change.
- `chore:` Dependency updates, configuration, or tooling maintenance.

*Example:* `docs: establish canonical project file and documentation workflow`

### Step 3: Atomic Stage Commits
When implementing multi-stage plans (such as Phase 2E Step 5B):
- Commit each approved stage independently once it reaches `PASS` status.
- Never bundle multiple architectural stages into a single monolithic commit.
- Never commit while in a `FAIL` or `BLOCKED` state.

---

## 8. Current Canonical Project Status

The single source of truth for current project status is maintained in [docs/README.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/README.md#L114-L134) (Section 4).

### Status Summary Table

| Milestone / Subsystem | Status | Verification Reference |
| :--- | :---: | :--- |
| **Phase 1: RBAC & User Management** | `PASS` | [PHASE_1_REPORT.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/phase-reports/phase-1/PHASE_1_REPORT.md) |
| **Phase 2A: Academic Hierarchy Models** | `PASS` | [PHASE_2A_IMPLEMENTATION_REPORT.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/phase-reports/phase-2a/PHASE_2A_IMPLEMENTATION_REPORT.md) |
| **Phase 2B: Timetable REST APIs** | `PASS` | [PHASE_2B_IMPLEMENTATION_REPORT.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/phase-reports/phase-2b/PHASE_2B_IMPLEMENTATION_REPORT.md) |
| **Phase 2C: Period-Wise Attendance Engine** | `PASS` | [PHASE_2C_IMPLEMENTATION_REPORT.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/phase-reports/phase-2c/PHASE_2C_IMPLEMENTATION_REPORT.md) |
| **Phase 2D: Frontend Period Attendance UI** | `PASS` | [PHASE_2D_IMPLEMENTATION_REPORT.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/phase-reports/phase-2d/PHASE_2D_IMPLEMENTATION_REPORT.md) |
| **Phase 2E Step 1: Student Enrollment** | `PASS` | [PHASE_2E_STEP_1_REPORT.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/phase-reports/phase-2e/PHASE_2E_STEP_1_REPORT.md) |
| **Phase 2E Step 2: Academic Master UI** | `PASS` | [PHASE_2E_STEP_2_IMPLEMENTATION_REPORT.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/phase-reports/phase-2e/PHASE_2E_STEP_2_IMPLEMENTATION_REPORT.md) |
| **Phase 2E Step 3: Interactive Timetable UI**| `PASS` | [PHASE_2E_STEP_3_IMPLEMENTATION_REPORT.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/phase-reports/phase-2e/PHASE_2E_STEP_3_IMPLEMENTATION_REPORT.md) |
| **Phase 2E Step 4: Role-Based Dashboard** | `PASS` | [PHASE_2E_STEP_4_FINAL_AUDIT.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/audits/phase-2e/PHASE_2E_STEP_4_FINAL_AUDIT.md) |
| **Phase 2E Step 5A: CSV Export & Security** | `PASS` | [PHASE_2E_STEP_5A_IMPLEMENTATION_REPORT.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/phase-reports/phase-2e/PHASE_2E_STEP_5A_IMPLEMENTATION_REPORT.md) |
| **Documentation & Test Reorganization** | `PASS` | [DOCUMENTATION_ORGANIZATION_REPORT.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/audits/phase-2e/DOCUMENTATION_ORGANIZATION_REPORT.md) |
| **Test Folder Safety Audit** | `PASS` (Audit Done) / **NOT APPROVED** (Runtime) | [TEST_FOLDER_INDEPENDENT_SAFETY_AUDIT.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/audits/phase-2e/TEST_FOLDER_INDEPENDENT_SAFETY_AUDIT.md) |
| **Phase 2E Step 5B: Audit Pipeline Remediation** | `BLOCKED` | **STRICT STOP ACTIVE** awaiting formal approval of V2.3 adjustments per [Independent Review](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/audits/phase-2e/PHASE_2E_STEP_5B_V2_2_INDEPENDENT_REVIEW.md). |

---

## 9. Enforcement & Compliance

All engineering agents and contributors must consult this workflow document prior to creating files, modifying tests, or altering documentation structures. Any pull request, automated agent turn, or commit that violates these folder boundaries, introduces duplicate plans, or bypasses test safety gates must be rejected.
