# Student Attendance Management System

A robust, enterprise-grade Full-Stack Academic Management Platform built on the MERN stack (Node.js, Express, React with Vite, Tailwind CSS) backed by a 3-node MongoDB Atlas Replica Set.

---

## 📚 Project Documentation Hub

All detailed technical documentation, phase implementation reports, architectural blueprints, and audit records have been organized under the [`docs/`](docs/README.md) directory:

👉 **[Open Complete Documentation Index (`docs/README.md`)](docs/README.md)**

### Key Documentation Links:
- **Current Active Remediation Plan (V2.2.0):** [PHASE_2E_STEP_5B_AUDIT_INTEGRITY_REMEDIATION_PLAN_V2.2.md](docs/plans/phase-2e/PHASE_2E_STEP_5B_AUDIT_INTEGRITY_REMEDIATION_PLAN_V2.2.md)
- **Independent V2.2 Technical Review:** [PHASE_2E_STEP_5B_V2_2_INDEPENDENT_REVIEW.md](docs/audits/phase-2e/PHASE_2E_STEP_5B_V2_2_INDEPENDENT_REVIEW.md)
- **System Architecture & Data Model:** [PERIOD_WISE_ATTENDANCE_ARCHITECTURE.md](docs/architecture/PERIOD_WISE_ATTENDANCE_ARCHITECTURE.md)
- **Deployment & Production Runbook:** [DEPLOYMENT_GUIDE.md](docs/implementation/DEPLOYMENT_GUIDE.md)
- **Audit Chain Root-Cause Investigation:** [PHASE_2E_STEP_5B_AUDIT_CHAIN_ROOT_CAUSE_REPORT.md](docs/audits/phase-2e/PHASE_2E_STEP_5B_AUDIT_CHAIN_ROOT_CAUSE_REPORT.md)

---

## 🏛️ System Overview

The Student Attendance Management System provides an end-to-end institutional workflow:
1. **Academic Hierarchy:** Academic Sessions, Departments, Class Sections, Subjects, and configurable daily Period Slots.
2. **Weekly Timetable Scheduling:** Conflict-free timetable slot assignments mapping teachers, subjects, classes, and periods.
3. **Period-Wise Attendance Engine:** Granular attendance marking (Present, Absent, Late, Excused) with immutable audit history and legacy zero-data-loss compatibility.
4. **Role-Based Access Control (RBAC):** Distinct interfaces and API authorization gates for `admin`, `teacher`, and `student` roles.
5. **Secure CSV Export Engine:** RFC 4180-compliant CSV exports with CSV formula injection defense for attendance summaries, daily sheets, and department analytics.
6. **Append-Only Cryptographic Audit Logging:** Linear HMAC-SHA256 hash-chained audit logging pipeline with optimistic concurrency control (OCC) and multi-epoch checkpointing.
7. **QR Code Attendance:** Teachers project a QR code (rotates every 20 seconds, with a 6-digit fallback code) for a lecture; students scan it on their phone to mark themselves present. Codes expire, duplicates are blocked, and remaining students can be marked absent when the session closes.
8. **Analytics & Predictions:** Monthly and daily attendance graphs, subject-wise percentages, class comparison, weekday patterns, the low-attendance list, and end-of-term projections with a risk level per student.
9. **Smart Notifications:** In-app bell plus optional email. Students and parents get low-attendance alerts, teachers get reminders for lectures not yet marked, admins get a daily summary, and parents get absence alerts.
10. **Parent Portal:** Parent accounts (created by admins) linked to one or more children: attendance, eligibility, a monthly calendar, absences, and a downloadable monthly CSV report.
11. **Leave Management:** Students or parents apply for leave; assigned teachers or admins approve or reject. Approval turns matching absences into “Excused”, and the attendance roster shows students on leave.
12. **Smart Timetable:** Class/teacher/room clash detection, a room register with free-room finder, substitute-teacher assignment with clash checks, and a dated schedule calendar. Substitutes can mark attendance for the lectures they cover.

---

## ⚡ Run It Locally (no MongoDB install or Atlas account needed)

Needs only Node.js 20+. Uses a local MongoDB replica set started by `mongodb-memory-server` (the first run downloads MongoDB, about 1–2 minutes).

**1. Install (once)**
```bash
npm --prefix backend install
npm --prefix frontend install
cp backend/.env.example backend/.env          # then set JWT_SECRET and AUDIT_HMAC_SECRET to long random strings
cp frontend/.env.example frontend/.env
```
In `backend/.env`, set `MONGO_URI=mongodb://127.0.0.1:27017/student_attendance?replicaSet=rs0`.

**2. Start the database** (terminal 1, leave it open; data is kept in `backend/.local-db`)
```bash
npm --prefix backend run db
```

**3. Load demo data** (once; it wipes the local database)
```bash
npm --prefix backend run seed:demo
```

**4. Start the backend** (terminal 2) **and the frontend** (terminal 3), then open http://localhost:5173
```bash
npm --prefix backend start
npm --prefix frontend run dev
```

### Demo logins

| Role | Email | Password |
|:--|:--|:--|
| Admin | `admin@demo.com` | `Admin@123` |
| Teacher | `neha@demo.com` (also `arjun@`, `kavita@`, `sanjay@`, `pradeep@`, `leena@`, `farhan@`, `meenakshi@`, `vikram@`, `anjali@demo.com`) | `Teacher@123` |
| Student | `student1@demo.com` … `student200@demo.com` | `Student@123` |
| Parent | `parent1@demo.com` (children: student1, student2), `parent2@demo.com` (child: student4) | `Parent@123` |
| Pending teacher | `rohit@demo.com` (blocked until an admin approves them in **Manage Users**) | `Teacher@123` |

The demo includes 1 admin, 10 teachers, 200 students in 5 class sections (40 each), 7 subjects, a full Mon–Fri timetable, period-wise attendance from the start of term (August) until yesterday, 50 students below 75% on the defaulter watchlist, parent accounts, leave requests, substitutions, rooms and sample notifications.

### Hosted backend (e.g. Render)
Set these in the hosting dashboard, never in committed files:
- `SEED_DEMO_IF_EMPTY=true` loads the demo data above on start-up, **only if the database has no students** (it never wipes existing data).
- `INITIAL_ADMIN_NAME`, `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD` make sure that admin login exists (created, or promoted and its password reset) on every start-up.

### Email notifications (optional)
Notifications always appear in the app (bell icon). To also send them by email, add your mail server to `backend/.env` and restart the backend:
```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=you@gmail.com
SMTP_PASS=your-app-password
SMTP_FROM=Attendify <you@gmail.com>
```
Admins can check the setup with **Notifications → Send test email**. See `backend/.env.example` for scheduler settings.

### QR scanning on phones
Browsers only allow camera access on `https://` or `localhost`. On a local network (e.g. `http://192.168.x.x:5173`) students can type the 6-digit code shown under the QR instead; once deployed on HTTPS, scanning works directly.

### Run every test suite
With the local database running:
```bash
echo TEST_MONGO_URI=mongodb://127.0.0.1:27017/student_attendance_test?replicaSet=rs0 > tests/.env.test
npm --prefix backend run test:all
```
`test:all` reseeds the isolated `student_attendance_test` database with the regression baseline (`tests/helpers/seed_regression_baseline.cjs`) before each of the 23 suites and prints a pass/fail matrix. It never touches `student_attendance`.

---

## 🚀 Quick Start Guide (MongoDB Atlas / Production)

### Prerequisites
- Node.js (v20+ or v24+)
- npm (v10+)
- MongoDB Atlas Replica Set (MongoDB 8.0+) with multi-document transaction support

### Backend Setup
```bash
cd backend
npm install
# Configure your environment variables in backend/.env:
# MONGO_URI, TEST_MONGO_URI, JWT_SECRET, AUDIT_HMAC_SECRET, PORT=5000, CLIENT_URL=http://localhost:5173

# Start development server
npm run dev

# Or start production server
npm start
```

### Frontend Setup
```bash
cd frontend
npm install

# Start Vite development server
npm run dev

# Build for production
npm run build
```

---

## 🧪 Testing & Verification

All automated test suites are organized in the dedicated [`tests/`](tests/README.md) directory. See **[`tests/README.md`](tests/README.md)** for execution runbooks and database safety guidelines.

```bash
# Core authentication and RBAC
npm --prefix backend run test
npm --prefix backend run test:rbac
npm --prefix backend run test:security
npm --prefix backend run test:admin-users
npm --prefix backend run test:teacher-login

# Phase 2 Subsystem Suites
npm --prefix backend run test:phase2a          # Academic Hierarchy Models
npm --prefix backend run test:phase2b          # Timetable & Hierarchy REST APIs
npm --prefix backend run test:phase2c          # Period-Wise Attendance Engine
npm --prefix backend run test:phase2d          # Frontend Integration
npm --prefix backend run test:phase2e-step1    # Student Enrollment
npm --prefix backend run test:phase2e-step2    # Academic UI Management
npm --prefix backend run test:phase2e-step3    # Timetable Manager
npm --prefix backend run test:phase2e-step4    # Role-Based Dashboards
npm --prefix backend run test:phase2e-step5a   # CSV Export Engine & Formula Sanitization
npm --prefix backend run test:phase2e-step5b   # Backend Audit Logging Pipeline
npm --prefix backend run test:e2e              # End-to-End Integration Flow

# Frontend Quality Gates
npm --prefix frontend run lint
npm --prefix frontend run build
```

---

## 🛡️ Current Project Status

- **Active Stage:** Phase 2E Step 5B (Backend Audit Logging Pipeline Remediation).
- **Execution Mode:** **STRICT STOP ACTIVE**. All planning and independent reviews are complete; awaiting final review of Version 2.3 architecture prior to Stage 1 execution.
- **Safety Guarantee:** All 4 protected orphan records, 6 preserved Step 2 test fixtures, 8 legacy attendance records, and 40 live audit log documents remain 100% intact.
