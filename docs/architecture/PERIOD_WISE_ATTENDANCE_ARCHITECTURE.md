# 🏛️ Phase 2: Period-Wise Attendance Architecture & Implementation Plan

**System**: Student Attendance Management System (MERN Stack)  
**Date**: November 10, 2026  
**Status**: 📋 **READ-ONLY ARCHITECTURE AUDIT & SPECIFICATION (AWAITING APPROVAL)**  
**Target Capability**: Period-wise, lecture-specific attendance tracking with academic timetable scheduling and subject analytics.

---

## 1. Current Architecture Findings & Gap Analysis

A comprehensive read-only audit of the existing codebase and MongoDB Atlas database was conducted.

### A. Database Collections & Index Findings
Inspection of the live database revealed three collections: `users`, `students`, and `attendances`.

```
Existing MongoDB Indexes:
- attendances:
    1. _id_ ({ _id: 1 })
    2. studentId_1_date_1 ({ studentId: 1, date: 1 }, UNIQUE: true)
- students:
    1. _id_ ({ _id: 1 })
    2. rollNo_1 ({ rollNo: 1 }, UNIQUE: true)
- users:
    1. _id_ ({ _id: 1 })
    2. email_1 ({ email: 1 }, UNIQUE: true)
```

#### ⚠️ Critical Index Limitation
In [backend/models/Attendance.js](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/models/Attendance.js), the unique compound index is:
```javascript
attendanceSchema.index({ studentId: 1, date: 1 }, { unique: true });
```
- **Consequence**: This enforces strictly **one record per student per calendar day**.
- In a period-wise system, a student attends multiple lectures per day (e.g. Period 1 at 09:00 for Mathematics, Period 2 at 10:00 for Physics).
- If Period 2 attendance is recorded for the same student on the same date, MongoDB rejects it with `E11000 duplicate key error`.
- **Solution Requirement**: The index must be transitioned safely using **MongoDB partial filter expressions** to avoid breaking pre-existing daily attendance records while enforcing uniqueness on `{ studentId, date, subjectId, periodNumber }` for period records.

---

### B. Existing Data State & Preservation Baseline
A live query of MongoDB Atlas confirmed:
- **Users (4 documents)**:
  - 1 Administrator (`Campus Administrator`, `bhawna@gmail.com`)
  - 3 Faculty Members (`Amit Sharma`, `Amit shah`, `Bhawna`)
- **Students (2 active roster documents)**:
  - `Rahul Sharma` (Roll: `101`, Class: `B.Tech CSE`, Email: `rahul@gmail.com`)
  - `Rahul Verma` (Roll: `102`, Class: `B.Tech CSE`, Email: `verma@gmail.com`)
- **Attendance (8 historical documents)**:
  - 2 historical records for active student `Rahul Sharma` (`2026-08-26`, `2026-11-04`).
  - 6 historical records referencing earlier test rollouts.
  - All 8 records contain only `{ studentId, date, status }` without subject or period references.

---

### C. Architectural Gaps in Current System

| Component | Current State | Period-Wise Requirement | Gap / Impact |
| :--- | :--- | :--- | :--- |
| **Attendance Unit** | 1 daily entry per student | 1 entry per student per **lecture slot** | Missing `subjectId`, `periodNumber`, `classSectionId`, `markedBy` |
| **Unique Constraint** | `{ studentId, date }` | `{ studentId, date, subjectId, periodNumber }` | Prevents recording multiple periods in a single day |
| **Academic Structure** | Loose string `className: "B.Tech CSE"` | Normalized Academic Session, Class, Section, Subject | No relationship between courses, sections, and semesters |
| **Faculty Assignment** | Any teacher can mark any student | Teachers only access **assigned** classes & subjects | IDOR vulnerability: unassigned teachers can alter other classes |
| **Timetable Schedule** | None | Institutional weekly timetable matrix | No concept of Day of Week, Period Slot, or Room No |
| **Save Mechanism** | Sequential client-side `for` loop | Atomic server-side `bulkWrite` | Network failure halfway through leaves partial attendance |
| **Attendance Status** | Binary: `Present` / `Absent` | `Present`, `Absent`, `Late`, `Excused` | Cannot record official leaves, OD (on-duty), or late arrivals |
| **Analytics & Alerts** | Single-day percentage | Subject-wise breakdown & 75% defaulter warnings | Students cannot see which specific subject is below 75% |

---

## 2. Proposed Academic Structure & Entity Model

To transition from loose strings to a robust, institution-grade college attendance platform, the following normalized academic entities are designed:

```mermaid
erDiagram
    AcademicSession ||--o{ ClassSection : defines
    Department ||--o{ Subject : offers
    Department ||--o{ ClassSection : organizes
    ClassSection ||--o{ Student : contains
    ClassSection ||--o{ TeacherAssignment : assigns
    Subject ||--o{ TeacherAssignment : covers
    User ||--o{ TeacherAssignment : assigned_to
    ClassSection ||--o{ TimetableSlot : schedules
    Subject ||--o{ TimetableSlot : includes
    User ||--o{ TimetableSlot : instructs
    Student ||--o{ Attendance : receives
    Subject ||--o{ Attendance : pertains_to
    ClassSection ||--o{ Attendance : belongs_to
```

---

### Proposed Mongoose Schemas

#### 1. `AcademicSession` Schema (`models/AcademicSession.js`)
Manages academic calendar years (e.g., Odd/Even semesters, 2026-2027):
```javascript
const academicSessionSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true }, // e.g. "2026-2027"
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  isCurrent: { type: Boolean, default: false },
  status: { type: String, enum: ["Upcoming", "Active", "Archived"], default: "Active" }
}, { timestamps: true });
```

#### 2. `Department` Schema (`models/Department.js`)
Collegiate academic departments:
```javascript
const departmentSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true }, // e.g. "Computer Science & Engineering"
  code: { type: String, required: true, unique: true, uppercase: true, trim: true }, // e.g. "CSE"
  description: { type: String }
}, { timestamps: true });
```

#### 3. `ClassSection` Schema (`models/ClassSection.js`)
Institutional cohort grouping (e.g., B.Tech CSE, 5th Semester, Section A):
```javascript
const classSectionSchema = new mongoose.Schema({
  academicSessionId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicSession", required: true },
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true },
  degree: { type: String, required: true }, // e.g. "B.Tech"
  year: { type: Number, required: true }, // e.g. 3
  semester: { type: Number, required: true }, // e.g. 5
  section: { type: String, required: true, default: "A" }, // e.g. "A", "B"
  name: { type: String, required: true } // Formatted: "B.Tech CSE - 5th Sem (Sec A)"
}, { timestamps: true });

classSectionSchema.index(
  { academicSessionId: 1, departmentId: 1, semester: 1, section: 1 },
  { unique: true }
);
```

#### 4. `Subject` Schema (`models/Subject.js`)
Courses offered within a semester:
```javascript
const subjectSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true }, // e.g. "Database Management Systems"
  code: { type: String, required: true, uppercase: true, trim: true }, // e.g. "CS-501"
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true },
  semester: { type: Number, required: true },
  type: { type: String, enum: ["Theory", "Practical", "Tutorial"], default: "Theory" },
  credits: { type: Number, default: 4 }
}, { timestamps: true });

subjectSchema.index({ code: 1, departmentId: 1 }, { unique: true });
```

#### 5. `PeriodSlot` Schema (`models/PeriodSlot.js`)
Institution-wide bell schedule / lecture timing slots:
```javascript
const periodSlotSchema = new mongoose.Schema({
  periodNumber: { type: Number, required: true, unique: true }, // e.g. 1, 2, 3...
  name: { type: String, required: true }, // e.g. "Period 1 (09:00 - 10:00)"
  startTime: { type: String, required: true }, // "09:00"
  endTime: { type: String, required: true }, // "10:00"
  isBreak: { type: Boolean, default: false }
});
```

#### 6. `TimetableSlot` Schema (`models/TimetableSlot.js`)
Weekly recurring master class schedule:
```javascript
const timetableSlotSchema = new mongoose.Schema({
  academicSessionId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicSession", required: true },
  classSectionId: { type: mongoose.Schema.Types.ObjectId, ref: "ClassSection", required: true },
  subjectId: { type: mongoose.Schema.Types.ObjectId, ref: "Subject", required: true },
  teacherId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  dayOfWeek: {
    type: String,
    enum: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
    required: true
  },
  periodNumber: { type: Number, required: true },
  roomNo: { type: String, default: "Main Hall" }
}, { timestamps: true });

// Prevent class scheduling conflicts:
timetableSlotSchema.index(
  { academicSessionId: 1, classSectionId: 1, dayOfWeek: 1, periodNumber: 1 },
  { unique: true }
);

// Prevent teacher double-booking conflicts:
timetableSlotSchema.index(
  { academicSessionId: 1, teacherId: 1, dayOfWeek: 1, periodNumber: 1 },
  { unique: true }
);
```

#### 7. `TeacherAssignment` Schema (`models/TeacherAssignment.js`)
Administrative mapping determining which teacher teaches which subject for a given class:
```javascript
const teacherAssignmentSchema = new mongoose.Schema({
  teacherId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  classSectionId: { type: mongoose.Schema.Types.ObjectId, ref: "ClassSection", required: true },
  subjectId: { type: mongoose.Schema.Types.ObjectId, ref: "Subject", required: true },
  academicSessionId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicSession", required: true }
}, { timestamps: true });

teacherAssignmentSchema.index(
  { teacherId: 1, classSectionId: 1, subjectId: 1, academicSessionId: 1 },
  { unique: true }
);
```

#### 8. Enhanced `Student` Schema (`models/Student.js`)
Extends existing schema with zero breaking changes:
```javascript
const studentSchema = new mongoose.Schema({
  name: { type: String, required: true },
  rollNo: { type: String, required: true, unique: true },
  email: { type: String, required: true },
  className: { type: String, required: true }, // Preserved for backward compatibility
  
  // Phase 2 Extensions (Optional / Progressive)
  classSectionId: { type: mongoose.Schema.Types.ObjectId, ref: "ClassSection", default: null },
  academicSessionId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicSession", default: null },
  semester: { type: Number, default: null },
  section: { type: String, default: null },
  status: { type: String, enum: ["Active", "Suspended", "Graduated"], default: "Active" }
});
```

#### 9. Period-Wise `Attendance` Schema (`models/Attendance.js`)
```javascript
const attendanceSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
  date: { type: String, required: true }, // "YYYY-MM-DD"
  
  // Phase 2 Period-Wise Extensions
  subjectId: { type: mongoose.Schema.Types.ObjectId, ref: "Subject", default: null },
  periodNumber: { type: Number, default: null }, // e.g. 1, 2, 3
  classSectionId: { type: mongoose.Schema.Types.ObjectId, ref: "ClassSection", default: null },
  timetableSlotId: { type: mongoose.Schema.Types.ObjectId, ref: "TimetableSlot", default: null },
  markedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  
  // Status: Present, Absent, Late, Excused
  status: {
    type: String,
    enum: ["Present", "Absent", "Late", "Excused"],
    required: true
  },
  remarks: { type: String, default: "" },
  isLegacy: { type: Boolean, default: false }
}, { timestamps: true });

// New Period-Wise Compound Unique Index (Partial Filter):
attendanceSchema.index(
  { studentId: 1, date: 1, subjectId: 1, periodNumber: 1 },
  {
    unique: true,
    partialFilterExpression: {
      subjectId: { $type: "objectId" },
      periodNumber: { $type: "number" }
    }
  }
);

// Legacy Compatibility Index (Partial Filter):
attendanceSchema.index(
  { studentId: 1, date: 1 },
  {
    unique: true,
    partialFilterExpression: { isLegacy: true }
  }
);
```

---

## 3. Safe Migration Strategy for Existing Attendance Records

### Zero Data Loss Guarantees
- **Rule 1**: Existing documents will **never** be deleted, dropped, or overwritten.
- **Rule 2**: Legacy student records (`Rahul Sharma` and `Rahul Verma`) remain fully queryable with their existing `rollNo` and `email`.
- **Rule 3**: Pre-existing daily attendance records (`2026-08-26`, `2026-11-04`, etc.) will be tagged with `isLegacy: true`.

### Migration Execution Plan
```mermaid
flowchart TD
    Step1["Step 1: Tag Historical Records<br/>Add isLegacy: true to all 8 existing records"]
    Step2["Step 2: Seed Default Academic Entities<br/>Create default Academic Session, Department, ClassSection, and Subjects"]
    Step3["Step 3: Link Existing Students<br/>Assign Rahul Sharma & Rahul Verma to B.Tech CSE ClassSection"]
    Step4["Step 4: Safe Index Migration<br/>Create new partial unique index; retire legacy index safely"]
    Step5["Step 5: Verify Integrity<br/>Verify legacy reports and new period endpoints both function"]

    Step1 --> Step2 --> Step3 --> Step4 --> Step5
```

1. **Tag Historical Records**:
   ```javascript
   await Attendance.updateMany(
     { isLegacy: { $exists: false } },
     { $set: { isLegacy: true } }
   );
   ```
2. **Seed Default Academic Structure**:
   - Academic Session: `2026-2027` (`Active: true`)
   - Department: `Computer Science & Engineering` (`CSE`)
   - ClassSection: `B.Tech CSE - 5th Sem (Sec A)`
   - Subjects: `CS-501: DBMS`, `CS-502: Operating Systems`, `CS-503: Computer Networks`, `CS-504: Theory of Computation`
   - Period Slots: Standard 7-period schedule (09:00 to 16:30)
3. **Link Existing Students**:
   - Update `Student` documents for `101` and `102` with `classSectionId` pointing to the newly created ClassSection while keeping `className: "B.Tech CSE"` intact.
4. **Index Transition**:
   - Drop `{ studentId: 1, date: 1 }` unconstrained unique index.
   - Add partial unique index `{ studentId: 1, date: 1, subjectId: 1, periodNumber: 1 }` where `subjectId` exists.
   - Add partial unique index `{ studentId: 1, date: 1 }` where `isLegacy: true`.

---

## 4. Required Backend API Endpoints

### A. Academic Setup & Timetable APIs (`/api/academic`)
| Method | Endpoint | Authorization | Description |
| :--- | :--- | :---: | :--- |
| `GET` | `/api/academic/sessions` | Admin, Teacher | List all academic sessions |
| `POST` | `/api/academic/sessions` | Admin only | Create new academic session |
| `GET` | `/api/academic/departments` | Admin, Teacher | List departments |
| `POST` | `/api/academic/departments` | Admin only | Create department |
| `GET` | `/api/academic/classes` | Admin, Teacher | List class sections (e.g. B.Tech CSE 5th Sem) |
| `POST` | `/api/academic/classes` | Admin only | Create class section |
| `GET` | `/api/academic/subjects` | Admin, Teacher | List subjects (filter by class/department) |
| `POST` | `/api/academic/subjects` | Admin only | Create subject |
| `GET` | `/api/academic/period-slots` | All Roles | List standard period timing slots |
| `POST` | `/api/academic/period-slots` | Admin only | Configure period timing slots |
| `POST` | `/api/academic/teacher-assignments` | Admin only | Assign teacher to class & subject |
| `GET` | `/api/academic/teacher-assignments/my` | Teacher only | Get logged-in teacher's assigned classes & subjects |
| `POST` | `/api/academic/timetable` | Admin only | Schedule a class timetable slot |
| `GET` | `/api/academic/timetable/class/:id` | Admin, Teacher, Student | Get weekly timetable for a class |
| `GET` | `/api/academic/timetable/my-schedule` | Teacher only | Get teacher's daily/weekly teaching schedule |

---

### B. Period-Wise Attendance APIs (`/api/attendance`)
| Method | Endpoint | Authorization | Description |
| :--- | :--- | :---: | :--- |
| `POST` | `/api/attendance/period/save-bulk` | Admin, Assigned Teacher | **Atomic Bulk Save**: Saves/updates entire lecture attendance in 1 atomic transaction |
| `GET` | `/api/attendance/period` | Admin, Assigned Teacher | Get attendance sheet for specific date, class, subject, period |
| `GET` | `/api/attendance/student/:id/summary` | Admin, Assigned Teacher | Get subject-wise attendance statistics for a student |
| `GET` | `/api/attendance/my-period-attendance` | Student | Logged-in student's subject-wise summary & period log |
| `GET` | `/api/attendance/reports/period-wise` | Admin, Teacher | Date-range, subject, class, and defaulter (< 75%) analytics |
| `GET` | `/api/attendance/date/:date` | Admin, Teacher | **Preserved Legacy API**: Returns historical daily attendance |
| `GET` | `/api/attendance/my-attendance` | Student | **Preserved Legacy API**: Returns daily aggregate stats |

---

## 5. Role-Based Access Rules & Security Matrix

```
Roles:
1. Admin (Full Institutional Authority)
2. Teacher (Scoped to Assigned Classes & Subjects)
3. Student (Self-Service Attendance Portal)
```

### Detailed Matrix:
1. **Teacher Privilege Boundary**:
   - A teacher can **only** mark attendance for a lecture if:
     - The teacher is explicitly assigned to that `classSectionId` and `subjectId` via `TeacherAssignment` OR scheduled in `TimetableSlot`.
     - Requesting attendance for an unassigned class returns **HTTP 403 Forbidden: "You are not assigned to teach this subject/class."**
   - Teachers cannot modify institutional structures (sessions, classes, departments, subjects).
2. **Student Isolation Boundary**:
   - Students can **only** query `/api/attendance/my-period-attendance` and `/api/attendance/my-attendance`.
   - The user's verified JWT email binds the query to `Student.findOne({ email: req.user.email })`. Any request body or query parameter containing a foreign student ID is ignored, preventing Insecure Direct Object References (IDOR).
3. **Admin Authority**:
   - Admin can view, mark, or override attendance across any class, subject, or period, and manage all academic assignments.

---

## 6. Required Frontend Pages & Changes

### A. Attendance Marking View (`pages/Attendance/Attendance.jsx`)
- **Lecture Selector Header**:
  - Date Picker (defaults to current date).
  - Class/Section Dropdown (Teachers only see their assigned classes; Admin sees all).
  - Subject Dropdown (auto-populates based on selected class and teacher assignment).
  - Period Dropdown (displays period numbers with clock times: *"Period 1 (09:00 - 10:00)"*).
- **Roster Table**:
  - Student Roll No, Name.
  - Multi-status selector pills: `Present` (Green), `Absent` (Red), `Late` (Amber), `Excused` (Blue).
  - Quick action toolbar: *"Mark All Present"*, *"Mark All Absent"*, *"Invert Selection"*.
- **Atomic Save Action**:
  - Single primary button: *"Save Lecture Attendance"*.
  - Calls `POST /api/attendance/period/save-bulk` in a single payload, with a loading spinner.

---

### B. Reports & Defaulter Analytics View (`pages/Reports/Reports.jsx`)
- **Report Mode Tabs**:
  1. **Lecture-wise Sheet**: Filter by date, class, subject, period to inspect individual lecture attendance.
  2. **Cumulative Subject Analytics**: Filter by class, subject, and date range. Displays total lectures held, lectures attended, and overall percentage.
  3. **75% Attendance Defaulter List**: Highlights students with attendance $< 75\%$ in red with a warning icon, showing how many consecutive lectures they must attend to restore eligibility.
- **Export Options**: Export table data to CSV and Print layout.

---

### C. Student Portal Upgrade (`pages/Dashboard/Dashboard.jsx`)
- **Subject-Wise Attendance Cards**:
  - Displays a card for every enrolled subject (e.g. *DBMS*, *OS*, *CN*).
  - Total lectures conducted vs attended.
  - Visual circular/linear progress bar with color coding:
    - 🟢 $\ge 75\%$: Eligible (Good Standing)
    - 🟡 $70\% - 74.9\%$: Warning
    - 🔴 $< 70\%$: Critical Shortage
  - Defaulter Recovery Calculator: *"You need to attend 4 more lectures to reach 75%."*
- **Recent Lectures History Table**:
  - Detailed log showing Date, Period Slot, Subject Name, Teacher Name, and Status.

---

### D. New Academic & Timetable Management Pages (Admin Portal)
- `pages/Academic/AcademicSetup.jsx`: Interface for Admin to configure Sessions, Departments, ClassSections, and Subjects.
- `pages/Timetable/TimetableManagement.jsx`: Interactive timetable matrix to assign faculty and subjects to weekly period slots.

---

## 7. Testing Plan

A rigorous automated test harness will be implemented for Phase 2:

1. **Schema & Index Validation Tests**:
   - Verify unique constraint rejects duplicate attendance on `{ studentId, date, subjectId, periodNumber }`.
   - Verify multiple periods on the same date for the same student succeed.
   - Verify historical 8 records remain intact and valid under the partial index.
2. **Teacher Authorization & IDOR Tests**:
   - Assigned teacher marks attendance $\rightarrow$ **HTTP 200 OK**.
   - Unassigned teacher attempts to mark attendance for another class $\rightarrow$ **HTTP 403 Forbidden**.
   - Student attempts to mark attendance $\rightarrow$ **HTTP 403 Forbidden**.
   - Unauthenticated visitor attempts to mark attendance $\rightarrow$ **HTTP 401 Unauthorized**.
3. **Atomic Bulk Write Tests**:
   - Submit batch of 50 student records $\rightarrow$ All 50 upserted in a single database operation.
   - Incomplete or malformed student ID $\rightarrow$ Handled cleanly without partial state corruption.
4. **Timetable Conflict Detection Tests**:
   - Attempt to schedule 2 classes in the same room/slot $\rightarrow$ Rejected.
   - Attempt to assign a teacher to 2 classes in the same period $\rightarrow$ Rejected with conflict error.
5. **Cumulative Analytics & 75% Formula Tests**:
   - Student with 15 present out of 20 lectures $\rightarrow$ $75.0\%$ (No warning).
   - Student with 14 present out of 20 lectures $\rightarrow$ $70.0\%$ (Warning triggered).
   - Defaulter formula verified: $\lceil (0.75 \times \text{Total} - \text{Present}) / 0.25 \rceil$.

---

## 8. Recommended Implementation Order (Divided into Small Phases)

To ensure maximum safety, zero disruption to current features, and complete verification at each step, Phase 2 is decomposed into 6 focused sub-phases:

```
┌────────────────────────────────────────────────────────────────────────┐
│ PHASE 2 IMPLEMENTATION ROADMAP                                         │
├────────────────────────────────────────────────────────────────────────┤
│ 2A. Academic Models & Zero-Data-Loss Migration Script                  │
│     - Create AcademicSession, Department, ClassSection, Subject, Slot  │
│     - Write migration script for existing students and legacy records  │
│     - Verify 100% preservation of database                             │
├────────────────────────────────────────────────────────────────────────┤
│ 2B. Academic Setup & Teacher Assignment REST APIs                      │
│     - CRUD endpoints for Academic structure                            │
│     - Timetable collision and teacher assignment verification          │
├────────────────────────────────────────────────────────────────────────┤
│ 2C. Period-Wise Attendance Backend Engine & Partial Unique Index       │
│     - Update Attendance.js schema with partial unique indexes          │
│     - Implement POST /api/attendance/period/save-bulk (bulkWrite)      │
│     - Implement subject-wise attendance aggregation pipeline           │
├────────────────────────────────────────────────────────────────────────┤
│ 2D. Frontend Attendance Marker Upgrade                                 │
│     - Class, Subject, and Period selection controls                    │
│     - Multi-status (Present, Absent, Late, Excused) toggles             │
│     - Single-click atomic bulk save with feedback                      │
├────────────────────────────────────────────────────────────────────────┤
│ 2E. Frontend Subject Analytics, Defaulter Reports & Student Dashboard  │
│     - Subject-wise progress cards on Student Portal                    │
│     - 75% attendance recovery calculator and warning banners           │
│     - Class defaulter reporting view with CSV export                   │
├────────────────────────────────────────────────────────────────────────┤
│ 2F. Full E2E Audit, Regression Suite & Documentation                   │
│     - Comprehensive automated test run                                 │
│     - Live database verification                                       │
│     - Final delivery report                                            │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 9. Next Action

This architecture audit and implementation plan is complete and in **read-only mode**. No source code or database records have been modified.

**Awaiting your approval before proceeding to Sub-Phase 2A.**
