# ⏱️ Phase 2C: Period-Wise Attendance Engine Implementation Report

**Date**: November 11, 2026  
**Module**: Phase 2C — Period-Wise Attendance Engine, Partial Unique Indexes & Analytics  
**Status**: ✅ **COMPLETED, FULLY TESTED & VERIFIED**  
**Data Safety**: **ZERO DATA LOSS** (All 4 users, 2 students, and 8 historical attendance records 100% preserved)

---

## 1. Executive Summary

Phase 2C completes the core Period-Wise Attendance Engine for the Student Attendance Management System, transforming the platform from single-day attendance tracking into a multi-period, multi-subject, schedule-aware institutional attendance engine:

1. **Schema Upgrades & Partial Unique Indexes**:
   - Upgraded [Attendance.js](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/models/Attendance.js) to support multiple periods, subjects, and sessions per student per day.
   - Migrated the obsolete unconstrained `{ studentId: 1, date: 1 }` index to MongoDB **partial filter unique indexes**:
     - `period_wise_attendance_unique`: Enforces unique attendance per `(studentId, date, subjectId, periodNumber)` strictly for period-wise records.
     - `legacy_attendance_unique`: Enforces `{ studentId: 1, date: 1 }` uniqueness strictly for historical legacy records (`isLegacy: true`).
     - `class_subject_date_period_idx`: Compound query index for fast roster lookups.
   - Safely verified the new partial indexes before removing the obsolete index. All 8 legacy attendance records were preserved intact.

2. **Bulk Attendance Processing API (`POST /api/attendance/period/save-bulk`)**:
   - Enables saving or updating an entire lecture roster in a single request.
   - Uses MongoDB atomic `bulkWrite` with `updateOne` and `upsert: true`.
   - Enforces server-side validations: academic session, class section, active subject, active period slot, timetable slot consistency, and teacher authorization.
   - Prevents duplicate lecture records and returns explicit breakdown (`totalStudents`, `savedCount`, `updatedCount`, `failedCount`, `failedRecords`).

3. **Period Roster Retrieval API (`GET /api/attendance/period`)**:
   - Retrieves enrolled students for a specified class section, subject, date, and period.
   - Merges current student enrollment with existing attendance records, clearly indicating marked vs unmarked status.
   - Enforces teacher authorization scoping (teachers can only query assigned classes and subjects).

4. **Student Attendance Summary & Analytics API (`GET /api/attendance/student/:id/summary`)**:
   - Computes overall and subject-wise metrics: total conducted lectures, present, absent, late, excused, attended (`Present + Late`), and attendance percentage.
   - Enforces the 75% university eligibility threshold (`isEligible`, `isDefaulter`).
   - Implements mathematical calculation of required additional lectures to achieve 75% attendance:
     $$\text{Required Additional Lectures } x = \max(0, \lceil 3T - 4 \times \text{Attended} \rceil)$$
   - Isolates legacy attendance records into a separate `legacy` section to prevent statistical pollution.

5. **Student Portal Scoped Attendance API (`GET /api/attendance/my-period-attendance`)**:
   - Strict IDOR immunity: resolves student identity solely through authenticated JWT token (`req.user.email`).
   - Supports filtering by date, date range (`startDate`/`endDate`), month (`YYYY-MM`), subject, and status.

6. **Period-Wise Reports & Defaulter Directory (`GET /api/attendance/reports/period-wise`)**:
   - Institutional filtering by academic session, department, class section, subject, date range, and status.
   - Returns overall statistics, subject-wise statistics, student-level attendance summaries, and filtered defaulter list (`percentage < 75.0%`).
   - Scoped for teacher role to only access assigned classes and subjects.

---

## 2. Attendance Schema & Index Architecture

### Schema Definition (`backend/models/Attendance.js`)

```javascript
const attendanceSchema = new mongoose.Schema(
  {
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },
    academicSessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicSession",
      default: null,
    },
    classSectionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ClassSection",
      default: null,
    },
    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Subject",
      default: null,
    },
    periodNumber: {
      type: Number,
      default: null,
    },
    date: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ["Present", "Absent", "Late", "Excused"],
      required: true,
    },
    markedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    remarks: {
      type: String,
      default: "",
      trim: true,
    },
    isLegacy: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);
```

### Partial Unique Index Migration Details

| Index Name | Keys | Options | Purpose |
| :--- | :--- | :--- | :--- |
| **`_id_`** | `_id: 1` | Default | Document primary key |
| **`period_wise_attendance_unique`** | `{ studentId: 1, date: 1, subjectId: 1, periodNumber: 1 }` | `unique: true`<br>`partialFilterExpression: { subjectId: { $type: "objectId" }, periodNumber: { $type: "number" } }` | Enforces single mark per lecture while permitting multiple periods/subjects per day. |
| **`legacy_attendance_unique`** | `{ studentId: 1, date: 1 }` | `unique: true`<br>`partialFilterExpression: { isLegacy: true }` | Preserves single-record daily uniqueness for historical pre-Phase 2 attendance. |
| **`class_subject_date_period_idx`** | `{ classSectionId: 1, subjectId: 1, date: 1, periodNumber: 1 }` | Standard | High-performance index for roster lookups and reports. |

Migration was executed via [backend/scripts/migrate_phase_2c_indexes.cjs](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/scripts/migrate_phase_2c_indexes.cjs) with verified zero data loss and idempotency.

---

## 3. API Endpoints Specification

Mounted under `/api/attendance` in [backend/routes/attendanceRoutes.js](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/routes/attendanceRoutes.js):

### A. Bulk Period Attendance Save

- **Method**: `POST`
- **Endpoint**: `/api/attendance/period/save-bulk`
- **Access**: `admin`, `teacher` (Scoped to assigned classes & subjects)
- **Request Body Example**:
  ```json
  {
    "academicSessionId": "6af329982f4e8b1e5f74d2a6",
    "classSectionId": "6af329982f4e8b1e5f74d2a8",
    "subjectId": "6af35f212f4e8b1e5f74d301",
    "periodNumber": 1,
    "date": "2026-11-16",
    "records": [
      { "studentId": "6a9e73e9aefc212d90327777", "status": "Present", "remarks": "On time" },
      { "studentId": "6af2f2c9703eff400c2184f3", "status": "Absent", "remarks": "Unexcused" }
    ]
  }
  ```
- **Response Example (`200 OK`)**:
  ```json
  {
    "message": "Bulk period attendance processed successfully.",
    "totalStudents": 2,
    "savedCount": 2,
    "updatedCount": 0,
    "failedCount": 0,
    "failedRecords": [],
    "lecture": {
      "academicSessionId": "6af329982f4e8b1e5f74d2a6",
      "classSectionId": "6af329982f4e8b1e5f74d2a8",
      "subjectId": "6af35f212f4e8b1e5f74d301",
      "periodNumber": 1,
      "date": "2026-11-16"
    }
  }
  ```
- **Status Codes**:
  - `200 OK`: Records processed successfully.
  - `400 Bad Request`: Missing fields, invalid date format, invalid period number, or all candidate records failed validation.
  - `403 Forbidden`: Teacher attempting to mark unassigned class/subject or timetable slot belonging to another teacher.
  - `404 Not Found`: Referenced session, class, or subject not found.
  - `409 Conflict`: Timetable slot conflict (period scheduled for another subject).

---

### B. Period Attendance Roster

- **Method**: `GET`
- **Endpoint**: `/api/attendance/period?classSectionId=...&subjectId=...&date=...&periodNumber=...`
- **Access**: `admin`, `teacher` (Scoped)
- **Response Example (`200 OK`)**:
  ```json
  {
    "lecture": {
      "academicSession": { "id": "...", "name": "2026-2027", "isCurrent": true },
      "classSection": { "id": "...", "name": "B.Tech CSE - Sec A", "section": "A", "semester": 1 },
      "subject": { "id": "...", "name": "Database Systems", "code": "CS-301", "type": "Theory" },
      "date": "2026-11-16",
      "periodNumber": 1,
      "totalStudents": 2,
      "markedCount": 2,
      "unmarkedCount": 0
    },
    "roster": [
      {
        "studentId": "6a9e73e9aefc212d90327777",
        "name": "Rahul Sharma",
        "rollNo": "101",
        "email": "rahul@gmail.com",
        "className": "B.Tech CSE",
        "status": "Present",
        "remarks": "On time",
        "attendanceId": "6af360012f4e8b1e5f74d310",
        "markedBy": { "name": "Bhawna", "email": "Bhawna@geetauniversity.edu.in" },
        "isMarked": true
      }
    ]
  }
  ```

---

### C. Student Attendance Summary & 75% Formula

- **Method**: `GET`
- **Endpoint**: `/api/attendance/student/:id/summary`
- **Access**: `admin`, `teacher` (assigned to student's class), `student` (own record only)
- **Calculation Formulas**:
  - **Conducted Lectures ($T$)**: Count of period-wise records ($\text{isLegacy} \neq \text{true}$).
  - **Attended Lectures ($\text{Attended}$)**: $\text{Present} + \text{Late}$
  - **Attendance Percentage**:
    $$\text{Percentage} = \begin{cases} 0.0 & \text{if } T = 0 \\ \left(\frac{\text{Attended}}{T} \times 100\right) & \text{if } T > 0 \end{cases}$$
  - **Eligibility**: $\text{isEligible} \iff \text{Percentage} \ge 75.0$
  - **Defaulter**: $\text{isDefaulter} \iff \text{Percentage} < 75.0$
  - **Required Lectures to Reach 75% ($x$)**:
    $$\frac{\text{Attended} + x}{T + x} \ge 0.75 \implies x \ge 3T - 4 \times \text{Attended}$$
    $$x = \max(0, \lceil 3T - 4 \times \text{Attended} \rceil)$$
  - **Safe Margin Lectures ($y$)**: How many consecutive lectures student can miss without dropping below 75%:
    $$y = \max\left(0, \left\lfloor \frac{4 \times \text{Attended} - 3T}{3} \right\rfloor\right)$$

- **Response Example (`200 OK`)**:
  ```json
  {
    "student": {
      "id": "6a9e73e9aefc212d90327777",
      "name": "Rahul Sharma",
      "rollNo": "101",
      "className": "B.Tech CSE",
      "email": "rahul@gmail.com"
    },
    "formula": {
      "definition": "Attendance percentage = ((Present + Late) / Total Conducted Lectures) * 100",
      "defaulterThreshold": 75.0,
      "requiredLecturesFormula": "ceil(3 * Total - 4 * Attended) where Attended = Present + Late"
    },
    "overall": {
      "totalLectures": 4,
      "present": 3,
      "absent": 1,
      "late": 0,
      "excused": 0,
      "attended": 3,
      "percentage": 75.0,
      "isEligible": true,
      "isDefaulter": false,
      "requiredLecturesTo75": 0,
      "marginLectures": 0
    },
    "subjectWise": [
      {
        "subject": { "id": "...", "name": "Database Systems", "code": "CS-301", "type": "Theory" },
        "totalLectures": 4,
        "present": 3,
        "absent": 1,
        "late": 0,
        "excused": 0,
        "attended": 3,
        "percentage": 75.0,
        "isEligible": true,
        "isDefaulter": false,
        "requiredLecturesTo75": 0,
        "marginLectures": 0
      }
    ],
    "legacy": {
      "totalDays": 2,
      "presentDays": 1,
      "absentDays": 1,
      "percentage": 50.0
    }
  }
  ```

---

### D. Student Portal Period Attendance

- **Method**: `GET`
- **Endpoint**: `/api/attendance/my-period-attendance`
- **Access**: `student` (own records strictly enforced via JWT email)
- **Supported Query Filters**:
  - `subjectId`: filter by subject ObjectId.
  - `date`: specific date (`YYYY-MM-DD`).
  - `startDate` & `endDate`: date range.
  - `month`: monthly view (`YYYY-MM`).
  - `status`: `Present`, `Absent`, `Late`, `Excused`.

---

### E. Period-Wise Reports & Defaulter Directory

- **Method**: `GET`
- **Endpoint**: `/api/attendance/reports/period-wise`
- **Access**: `admin`, `teacher` (Scoped to assigned classes & subjects)
- **Query Filters**: `academicSessionId`, `departmentId`, `classSectionId`, `subjectId`, `startDate`, `endDate`, `status`, `onlyDefaulters=true`.
- **Response Structure**:
  - `overallStats`: Institution / class aggregate statistics.
  - `subjectStats`: Subject-wise breakdowns.
  - `studentStats`: Enrolled student roster with attendance percentages (including students with 0% attendance).
  - `defaulters`: Filtered list of students below 75% attendance.
  - `defaulterCount`: Total count of defaulter students.

---

## 4. Automated Test Results (15/15 Scenarios)

The comprehensive automated test suite was authored at [tests/backend/phase-2c/test_phase_2c_attendance.cjs](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/tests/backend/phase-2c/test_phase_2c_attendance.cjs) (`npm run test:phase2c`):

| # | Test Scenario | Verified Behavior | Status |
| :-: | :--- | :--- | :---: |
| **1** | Multiple periods on same day | Saved Period 1 and Period 2 on same date for same student without collision | ✅ **PASSED** |
| **2** | Multiple subjects on same day | Saved Subject A and Subject B on same date; both records coexist cleanly | ✅ **PASSED** |
| **3** | Duplicate attendance prevention | Direct duplicate insert rejected by DB unique index `period_wise_attendance_unique` (`E11000`) | ✅ **PASSED** |
| **4** | Bulk attendance saving | `POST /api/attendance/period/save-bulk` saved full class roster with detailed stats | ✅ **PASSED** |
| **5** | Updating existing attendance | Re-submitting attendance for same lecture updated existing records (`updatedCount: 2`) | ✅ **PASSED** |
| **6** | Invalid student IDs | Invalid ObjectId and non-enrolled students rejected with explicit reasons in `failedRecords` | ✅ **PASSED** |
| **7** | Unauthorized teacher access | Unassigned teacher blocked from saving attendance and accessing roster (`HTTP 403`) | ✅ **PASSED** |
| **8** | Unassigned subject access | Assigned teacher blocked from saving attendance for unassigned subject (`HTTP 403`) | ✅ **PASSED** |
| **9** | Invalid timetable slot | Collision detected when saving attendance for conflicting scheduled slot (`HTTP 409`) | ✅ **PASSED** |
| **10** | Student portal data isolation | Student only accesses own attendance log; cross-student summary returns `HTTP 403` | ✅ **PASSED** |
| **11** | Attendance % calculation | 3 Present / 4 Total accurately calculates to 75.0% (`isEligible: true`) | ✅ **PASSED** |
| **12** | 75% Defaulter calculation | 1 Present / 4 Total computes 25.0% (`isDefaulter: true`, requires 8 lectures to recover) | ✅ **PASSED** |
| **13** | Legacy records preservation | All 8 legacy records intact; reported in separate `legacy` block | ✅ **PASSED** |
| **14** | Existing API compatibility | Legacy endpoints `/my-attendance` and `/date/:date` remain 100% operational | ✅ **PASSED** |
| **15** | Concurrent duplicate requests | Simultaneous concurrent bulk requests resolve idempotently with 1 document in DB | ✅ **PASSED** |

---

## 5. Full Regression & Build Verification

| Test Suite / Tool | Command | Scope | Result |
| :--- | :--- | :--- | :---: |
| **Phase 2C Period Attendance Suite** | `npm run test:phase2c` | All 15 period attendance scenarios | ✅ **15 / 15 Passed** |
| **Phase 2B API Integration Suite** | `npm run test:phase2b` | All 7 entity routes, collision prevention, teacher scoping | ✅ **8 / 8 Passed** |
| **Phase 2A Models & Integrity Suite** | `npm run test:phase2a` | Schema validations, duplicate indexes, data preservation | ✅ **8 / 8 Passed** |
| **Admin User Management Suite** | `npm run test:admin-users` | User directory, approval permissions, teacher activation | ✅ **7 / 7 Passed** |
| **Teacher Login Suite** | `npm run test:teacher-login` | Case-insensitive login, regex safety, legacy casing | ✅ **8 / 8 Passed** |
| **Backend Authentication Suite** | `npm run test` | Protected routes, JWT token issuance & expiration | ✅ **13 / 13 Passed** |
| **Frontend Linter** | `npm --prefix frontend run lint` | 12 files, 104 rules (`oxlint`) | ✅ **0 Warnings, 0 Errors** |
| **Frontend Production Build** | `npm --prefix frontend run build` | Vite client bundle compilation | ✅ **Built in 512ms** |

---

## 6. Live Database State & Collection Counts

Database backup created prior to migration:  
`backend/backups/db_backup_2026-11-10T14-58-40-005Z.json`

| Collection | Pre-Phase 2C Count | Post-Phase 2C Count | Status |
| :--- | :---: | :---: | :--- |
| **`users`** | **4** | **4** | ✅ 100% Preserved (3 Teachers, 1 Admin) |
| **`students`** | **2** | **2** | ✅ 100% Preserved (Rahul Sharma, Rahul Verma) |
| **`attendances`** | **8** | **8** | ✅ 100% Preserved (All 8 marked `isLegacy: true`) |
| **`academicsessions`** | **1** | **1** | ✅ `2026-2027` (Active) |
| **`departments`** | **1** | **1** | ✅ `CSE` |
| **`classsections`** | **1** | **1** | ✅ `B.Tech CSE - Sec A` |
| **`periodslots`** | **7** | **7** | ✅ Standard Institutional Period Slots |
| **`subjects`** | **0** | **0** | ✅ Clean (Dynamically managed) |
| **`teacherassignments`** | **0** | **0** | ✅ Clean (Dynamically managed) |
| **`timetableslots`** | **0** | **0** | ✅ Clean (Dynamically managed) |

---

## 7. Summary of Files Created & Modified

### New Files:
- [backend/controllers/periodAttendanceController.js](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/periodAttendanceController.js): Full implementation of the 5 period attendance endpoints and statistics engine.
- [backend/scripts/migrate_phase_2c_indexes.cjs](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/scripts/migrate_phase_2c_indexes.cjs): Safe, idempotent partial unique index migration script.
- [backend/scripts/inspect_indexes.cjs](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/scripts/inspect_indexes.cjs): Diagnostic script for verifying collection indexes and document counts.
- [tests/backend/phase-2c/test_phase_2c_attendance.cjs](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/tests/backend/phase-2c/test_phase_2c_attendance.cjs): Automated 15-scenario test suite.
- `PHASE_2C_IMPLEMENTATION_REPORT.md`: Comprehensive phase report.

### Modified Files:
- [backend/models/Attendance.js](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/models/Attendance.js): Added period-wise fields and partial unique index definitions.
- [backend/routes/attendanceRoutes.js](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/routes/attendanceRoutes.js): Mounted Phase 2C routes with RBAC authorization while preserving legacy endpoints.
- [backend/utils/validators.js](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/validators.js): Added `isValidDateFormat`.
- [backend/package.json](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/package.json): Added `test:phase2c` and `migrate:phase2c` scripts.

---

## 8. Remaining Limitations & Readiness for Phase 2D

- **Backend Readiness**: The period-wise attendance REST API and database layer are 100% complete, fully tested, and verified against all collision and IDOR security constraints.
- **Next Phase (Phase 2D)**: Frontend Integration & Period-Wise UI.
  - Implement dynamic Period Attendance marking page with class/subject/slot selectors.
  - Implement Student Attendance Analytics dashboard with 75% progress gauges and subject breakdowns.
  - Implement Period-Wise Reports and Defaulter filters for Admin/Teacher.
  - Strictly awaiting user approval before initiating Phase 2D.
