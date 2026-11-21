# Student Attendance Management System

A robust, enterprise-grade Full-Stack Academic Management Platform built on the MERN stack (Node.js, Express, React with Vite, Tailwind CSS) backed by a 3-node MongoDB Atlas Replica Set.

---

## 📚 Project Documentation Hub

All detailed technical documentation, phase implementation reports, architectural blueprints, and audit records have been organized under the [`docs/`](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/docs/README.md) directory:

👉 **[Open Complete Documentation Index (`docs/README.md`)](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/docs/README.md)**

### Key Documentation Links:
- **Current Active Remediation Plan (V2.2.0):** [PHASE_2E_STEP_5B_AUDIT_INTEGRITY_REMEDIATION_PLAN_V2.2.md](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/docs/plans/phase-2e/PHASE_2E_STEP_5B_AUDIT_INTEGRITY_REMEDIATION_PLAN_V2.2.md)
- **Independent V2.2 Technical Review:** [PHASE_2E_STEP_5B_V2_2_INDEPENDENT_REVIEW.md](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/docs/audits/phase-2e/PHASE_2E_STEP_5B_V2_2_INDEPENDENT_REVIEW.md)
- **System Architecture & Data Model:** [PERIOD_WISE_ATTENDANCE_ARCHITECTURE.md](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/docs/architecture/PERIOD_WISE_ATTENDANCE_ARCHITECTURE.md)
- **Deployment & Production Runbook:** [DEPLOYMENT_GUIDE.md](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/docs/implementation/DEPLOYMENT_GUIDE.md)
- **Audit Chain Root-Cause Investigation:** [PHASE_2E_STEP_5B_AUDIT_CHAIN_ROOT_CAUSE_REPORT.md](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/docs/audits/phase-2e/PHASE_2E_STEP_5B_AUDIT_CHAIN_ROOT_CAUSE_REPORT.md)

---

## 🏛️ System Overview

The Student Attendance Management System provides an end-to-end institutional workflow:
1. **Academic Hierarchy:** Academic Sessions, Departments, Class Sections, Subjects, and configurable daily Period Slots.
2. **Weekly Timetable Scheduling:** Conflict-free timetable slot assignments mapping teachers, subjects, classes, and periods.
3. **Period-Wise Attendance Engine:** Granular attendance marking (Present, Absent, Late, Excused) with immutable audit history and legacy zero-data-loss compatibility.
4. **Role-Based Access Control (RBAC):** Distinct interfaces and API authorization gates for `admin`, `teacher`, and `student` roles.
5. **Secure CSV Export Engine:** RFC 4180-compliant CSV exports with CSV formula injection defense for attendance summaries, daily sheets, and department analytics.
6. **Append-Only Cryptographic Audit Logging:** Linear HMAC-SHA256 hash-chained audit logging pipeline with optimistic concurrency control (OCC) and multi-epoch checkpointing.

---

## 🚀 Quick Start Guide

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

All automated test suites are organized in the dedicated [`tests/`](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/tests/README.md) directory. See **[`tests/README.md`](file:///C:/Users/pc/Desktop/Student_Attendence_Management_System/tests/README.md)** for execution runbooks and database safety guidelines.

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
