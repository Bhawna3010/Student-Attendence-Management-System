# 🏛️ Phase 2B: Academic Hierarchy & Timetable REST APIs Implementation Report

**Date**: November 10, 2026  
**Module**: Phase 2B — Academic Setup, Teacher Scoping & Timetable Collision REST APIs  
**Status**: ✅ **COMPLETED, FULLY TESTED & VERIFIED**  
**Data Safety**: **ZERO DATA LOSS** (All users, passwords, students, and 8 historical attendance records 100% preserved)

---

## 1. Executive Summary

Phase 2B implements the institutional REST API layer for academic structure and scheduling in the Student Attendance Management System:

1. **Academic Hierarchy Endpoints**: Implemented full CRUD capabilities for Academic Sessions, Departments, Class Sections, Subjects, Period Slots, Teacher Assignments, and Timetable Slots.
2. **Strict Admin Master Authority**: Only authenticated administrators can create, update, or soft-delete master academic entities.
3. **Server-Side Teacher Authorization Scoping & IDOR Immunity**:
   - Teachers can **only** list and view classes and subjects they are actively assigned to teach.
   - Teachers can **only** view their own personal timetable slots.
   - Any attempt by a teacher to view an unassigned class, student roster, or subject returns **HTTP 403 Forbidden**.
4. **Timetable Collision & Double-Booking Prevention**:
   - **Classroom Collision**: Enforces that a class section cannot have two lectures scheduled in the same period on the same day (**HTTP 409 Conflict**).
   - **Teacher Double-Booking**: Enforces that a teacher cannot be scheduled to teach two different classes in the same period on the same day (**HTTP 409 Conflict**).
5. **Safe Soft-Deletion Strategy**: Records referenced by ongoing academic workflows are archived or inactivated (`status: "Archived"` or `"Inactive"` or `"Cancelled"`) rather than permanently deleted.
6. **Zero Regression**: Verified that existing authentication, RBAC, legacy student APIs, and the frontend production build remain completely functional.

---

## 2. API Architecture & Endpoint Specification

The APIs are mounted under `/api/academic` and `/api/timetable` in [backend/server.js](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/server.js).

### A. Academic Sessions API (`/api/academic/sessions`)

| Method | Endpoint | Authorization | Description | Status Codes |
| :--- | :--- | :---: | :--- | :---: |
| `POST` | `/api/academic/sessions` | `admin` | Create a new academic calendar session | 201, 400, 409 |
| `GET` | `/api/academic/sessions` | `admin`, `teacher` | List all academic sessions (ordered by date) | 200 |
| `GET` | `/api/academic/sessions/:id` | `admin`, `teacher` | Get session details by ID | 200, 400, 404 |
| `PUT` | `/api/academic/sessions/:id` | `admin` | Update session details | 200, 400, 404, 409 |
| `PUT` | `/api/academic/sessions/:id/activate` | `admin` | Set session as current active (unsets others) | 200, 400, 404 |
| `DELETE`| `/api/academic/sessions/:id` | `admin` | Safe soft-archive session (`status: "Archived"`) | 200, 400, 404 |

---

### B. Departments API (`/api/academic/departments`)

| Method | Endpoint | Authorization | Description | Status Codes |
| :--- | :--- | :---: | :--- | :---: |
| `POST` | `/api/academic/departments` | `admin` | Create department (auto-uppercases code) | 201, 400, 409 |
| `GET` | `/api/academic/departments` | `admin`, `teacher` | List departments | 200 |
| `GET` | `/api/academic/departments/:id` | `admin`, `teacher` | Get department details | 200, 400, 404 |
| `PUT` | `/api/academic/departments/:id` | `admin` | Update department name/code | 200, 400, 404, 409 |
| `DELETE`| `/api/academic/departments/:id` | `admin` | Soft-deactivate department (`status: "Inactive"`) | 200, 400, 404 |

---

### C. Class Sections API (`/api/academic/classes`)

| Method | Endpoint | Authorization | Description | Status Codes |
| :--- | :--- | :---: | :--- | :---: |
| `POST` | `/api/academic/classes` | `admin` | Create class section (e.g. B.Tech CSE Sem 5 Sec A) | 201, 400, 404, 409 |
| `GET` | `/api/academic/classes` | `admin`, `teacher` | List classes (**Teacher: Scoped to assigned classes**) | 200 |
| `GET` | `/api/academic/classes/:id` | `admin`, `teacher` | Class details (**Teacher: 403 if unassigned**) | 200, 400, 403, 404 |
| `GET` | `/api/academic/classes/:id/students` | `admin`, `teacher` | List students enrolled (**Teacher: 403 if unassigned**) | 200, 400, 403, 404 |
| `PUT` | `/api/academic/classes/:id` | `admin` | Update class section details | 200, 400, 404, 409 |
| `DELETE`| `/api/academic/classes/:id` | `admin` | Safe soft-archive class (`status: "Archived"`) | 200, 400, 404 |

---

### D. Subjects API (`/api/academic/subjects`)

| Method | Endpoint | Authorization | Description | Status Codes |
| :--- | :--- | :---: | :--- | :---: |
| `POST` | `/api/academic/subjects` | `admin` | Create Theory / Practical subject | 201, 400, 404, 409 |
| `GET` | `/api/academic/subjects` | `admin`, `teacher` | List subjects (**Teacher: Scoped to assigned subjects**) | 200 |
| `GET` | `/api/academic/subjects/:id` | `admin`, `teacher` | Subject details (**Teacher: 403 if unassigned**) | 200, 400, 403, 404 |
| `PUT` | `/api/academic/subjects/:id` | `admin` | Update subject details | 200, 400, 404, 409 |
| `DELETE`| `/api/academic/subjects/:id` | `admin` | Safe soft-deactivate subject (`status: "Inactive"`) | 200, 400, 404 |

---

### E. Period Slots API (`/api/academic/period-slots`)

| Method | Endpoint | Authorization | Description | Status Codes |
| :--- | :--- | :---: | :--- | :---: |
| `POST` | `/api/academic/period-slots` | `admin` | Configure period timing slot (24hr `HH:mm`) | 201, 400, 409 |
| `GET` | `/api/academic/period-slots` | `admin`, `teacher` | List institutional period slots | 200 |
| `GET` | `/api/academic/period-slots/:id`| `admin`, `teacher` | Get period slot details | 200, 400, 404 |
| `PUT` | `/api/academic/period-slots/:id`| `admin` | Update period timing | 200, 400, 404, 409 |
| `DELETE`| `/api/academic/period-slots/:id`| `admin` | Safe soft-deactivate slot (`status: "Inactive"`) | 200, 400, 404 |

---

### F. Teacher Assignments API (`/api/academic/teacher-assignments`)

| Method | Endpoint | Authorization | Description | Status Codes |
| :--- | :--- | :---: | :--- | :---: |
| `POST` | `/api/academic/teacher-assignments` | `admin` | Assign teacher to a class & subject | 201, 400, 403, 404, 409 |
| `GET` | `/api/academic/teacher-assignments` | `admin`, `teacher` | List assignments (**Teacher: Scoped to own**) | 200 |
| `GET` | `/api/academic/teacher-assignments/:id` | `admin`, `teacher` | Assignment details (**Teacher: 403 if foreign**) | 200, 400, 403, 404 |
| `PUT` | `/api/academic/teacher-assignments/:id` | `admin` | Update assignment | 200, 400, 404 |
| `DELETE`| `/api/academic/teacher-assignments/:id` | `admin` | Safe soft-deactivate assignment | 200, 400, 404 |

---

### G. Timetable API (`/api/timetable`)

| Method | Endpoint | Authorization | Description | Status Codes |
| :--- | :--- | :---: | :--- | :---: |
| `POST` | `/api/timetable` | `admin` | Schedule lecture slot with dual collision checks | 201, 400, 403, 404, 409 |
| `GET` | `/api/timetable` | `admin`, `teacher` | List timetable slots (**Teacher: Scoped to own slots**) | 200 |
| `GET` | `/api/timetable/my-schedule` | `teacher`, `admin` | Get teacher's weekly personal schedule matrix | 200 |
| `GET` | `/api/timetable/class/:classSectionId` | `admin`, `teacher`, `student` | Class section weekly timetable (**Scoped by role**) | 200, 400, 403, 404 |
| `GET` | `/api/timetable/:id` | `admin`, `teacher` | Slot details (**Teacher: 403 if unassigned**) | 200, 400, 403, 404 |
| `PUT` | `/api/timetable/:id` | `admin` | Update timetable slot with collision re-checks | 200, 400, 404, 409 |
| `DELETE`| `/api/timetable/:id` | `admin` | Safe soft-cancel slot (`status: "Cancelled"`) | 200, 400, 404 |

---

## 3. Sample Requests & Responses

### A. Create Timetable Slot (with Collision Detection)
**`POST /api/timetable`**
```json
// Headers: Authorization: Bearer <AdminJWT>
{
  "academicSessionId": "6af329982f4e8b1e5f74d2a7",
  "classSectionId": "6af329982f4e8b1e5f74d2a8",
  "subjectId": "6af331002f4e8b1e5f74d2b1",
  "teacherId": "6aead6522ba99244d48751de",
  "dayOfWeek": "Monday",
  "periodNumber": 1,
  "roomNo": "Lab-3"
}
```
**Response (HTTP 201 Created)**:
```json
{
  "message": "Timetable slot scheduled successfully.",
  "slot": {
    "_id": "6af332802f4e8b1e5f74d2bc",
    "academicSessionId": "6af329982f4e8b1e5f74d2a7",
    "classSectionId": "6af329982f4e8b1e5f74d2a8",
    "subjectId": "6af331002f4e8b1e5f74d2b1",
    "teacherId": "6aead6522ba99244d48751de",
    "dayOfWeek": "Monday",
    "periodNumber": 1,
    "roomNo": "Lab-3",
    "status": "Active"
  }
}
```

**Conflict Example (HTTP 409 Conflict - Classroom Collision)**:
```json
{
  "message": "Classroom Collision: \"B.Tech CSE - Sec A\" already has \"Database Management Systems\" scheduled on Monday during Period 1.",
  "conflictType": "CLASS_COLLISION"
}
```

---

### B. Teacher Scoped Schedule
**`GET /api/timetable/my-schedule`**
```json
// Headers: Authorization: Bearer <TeacherJWT>
```
**Response (HTTP 200 OK)**:
```json
{
  "teacherId": "6aead6522ba99244d48751de",
  "totalWeeklyLectures": 4,
  "scheduleByDay": {
    "Monday": [
      {
        "_id": "6af332802f4e8b1e5f74d2bc",
        "periodNumber": 1,
        "roomNo": "Lab-3",
        "subjectId": { "name": "Database Management Systems", "code": "CS-501", "type": "Theory" },
        "classSectionId": { "name": "B.Tech CSE - Sec A", "degree": "B.Tech", "semester": 1, "section": "A" }
      }
    ],
    "Tuesday": [],
    "Wednesday": [],
    "Thursday": [],
    "Friday": [],
    "Saturday": []
  }
}
```

---

## 4. Security & Validation Safeguards

1. **Server-Side Teacher Authorization Scoping**:
   - Class and subject listing queries dynamically query `TeacherAssignment` and `TimetableSlot` to build the authorized ID whitelist for the authenticated teacher.
   - Teachers cannot alter query parameters or pass arbitrary IDs to access unassigned cohorts.
2. **Strict Parameter Validation**:
   - All `:id` parameters and referenced IDs are verified via `mongoose.isValidObjectId()`. Malformed IDs immediately return **HTTP 400 Bad Request**.
3. **Date & Time Range Validation**:
   - `startDate < endDate` strictly validated before session creation/update.
   - `startTime < endTime` with 24-hour `HH:mm` format strictly validated for period slots.
4. **Collision & Conflict Prevention**:
   - Compound index constraints backed by active server-side duplicate checks.
5. **Soft Deletion**:
   - Deleting active master data marks the record as `Archived`, `Inactive`, or `Cancelled`, preserving historical attendance integrity.

---

## 5. Automated Verification Results

A dedicated automated test suite was authored at [tests/backend/phase-2b/test_phase_2b_apis.cjs](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/tests/backend/phase-2b/test_phase_2b_apis.cjs) (`npm run test:phase2b`):

| # | Test Scenario | Verified Behavior | Status |
| :-: | :--- | :--- | :---: |
| **1** | Academic Sessions API | Unauth (401), Teacher (403), Invalid Date (400), Admin Create (201), Duplicate (409), Soft-Archive (200) | ✅ **PASSED** |
| **2** | Departments API | Uppercase code, Duplicate (409), Teacher Block (403), Soft-Deactivate (200) | ✅ **PASSED** |
| **3** | Class Sections & Teacher Scoping | Admin create (201), Duplicate (409), Teacher hidden from unassigned (200), Direct IDOR access (403), Student roster IDOR (403) | ✅ **PASSED** |
| **4** | Subjects API | Theory/Practical types, Duplicate code (409), Teacher unassigned IDOR (403) | ✅ **PASSED** |
| **5** | Period Slots API | Invalid format (400), Inverted timing (400), Valid creation (201), List (200) | ✅ **PASSED** |
| **6** | Teacher Assignment & Scoping Unlock | Student reject (400), Duplicate assignment (409), Dynamic unlock of class & subject access upon assignment | ✅ **PASSED** |
| **7** | Timetable Collision Prevention | 1. Classroom collision strictly blocked (HTTP 409)<br>2. Teacher double-booking strictly blocked (HTTP 409)<br>3. Schedule retrieval (200) | ✅ **PASSED** |
| **8** | Malformed ObjectId Handling | All 7 entity routes reject malformed IDs with HTTP 400 and non-existent IDs with HTTP 404 | ✅ **PASSED** |

---

## 6. Full Regression Verification

| Test Suite / Tool | Command | Scope | Result |
| :--- | :--- | :--- | :---: |
| **Phase 2B API Integration Suite** | `npm run test:phase2b` | All 7 new entity routes, collision prevention, teacher scoping | ✅ **8 / 8 Passed** |
| **Phase 2A Models & Integrity Suite** | `npm run test:phase2a` | Schema validations, duplicate indexes, data preservation | ✅ **8 / 8 Passed** |
| **Admin User Management Suite** | `npm run test:admin-users` | User directory, approval permissions, teacher activation | ✅ **7 / 7 Passed** |
| **Teacher Login Suite** | `npm run test:teacher-login` | Case-insensitive login, regex safety, legacy casing | ✅ **8 / 8 Passed** |
| **Backend Authentication Suite** | `npm run test` | Protected routes, JWT token issuance & expiration | ✅ **13 / 13 Passed** |
| **Backend Syntax Checks** | `node --check ...` | All server, model, controller, route, and script files | ✅ **0 Errors** |
| **Frontend Linter** | `npm --prefix frontend run lint` | 12 files, 104 rules (`oxlint`) | ✅ **0 Warnings, 0 Errors** |
| **Frontend Production Build** | `npm --prefix frontend run build` | Vite client bundle compilation | ✅ **Built in 510ms** |

---

## 7. Live Database Count Comparison

Direct query on MongoDB Atlas confirms zero data loss:

| Collection | Count | Integrity Status |
| :--- | :---: | :--- |
| **`users`** | **4** | ✅ 100% Preserved (3 Teachers, 1 Admin) |
| **`students`** | **2** | ✅ 100% Preserved (Linked to ClassSection `B.Tech CSE - Sec A`) |
| **`attendances`** | **8** | ✅ 100% Preserved (All tagged with `isLegacy: true`) |
| **`academicsessions`** | **1** | ✅ `2026-2027` (Active) |
| **`departments`** | **1** | ✅ `CSE` Department |
| **`classsections`** | **1** | ✅ `B.Tech CSE - Sec A` |
| **`periodslots`** | **7** | ✅ Standard Institutional Period Slots |
| **`subjects`** | **0** | ✅ Clean (Dynamically managed via API) |
| **`teacherassignments`** | **0** | ✅ Clean (Dynamically managed via API) |
| **`timetableslots`** | **0** | ✅ Clean (Dynamically managed via API) |

---

## 8. Summary of Files Created & Modified

### New Files:
- `backend/utils/validators.js` (ObjectId, date range, 24hr time format validators)
- `backend/controllers/academicController.js` (Sessions, Departments, Classes, Subjects, Slots, Assignments)
- `backend/controllers/timetableController.js` (Timetable scheduling, collision detection, teacher schedule matrix)
- `backend/routes/academicRoutes.js` (Mounted under `/api/academic`)
- `backend/routes/timetableRoutes.js` (Mounted under `/api/timetable`)
- `tests/backend/phase-2b/test_phase_2b_apis.cjs` (Automated API integration test suite)
- `PHASE_2B_IMPLEMENTATION_REPORT.md`

### Modified Files:
- `backend/server.js` (Mounted `/api/academic` and `/api/timetable`)
- `backend/package.json` (Registered `test:phase2b`)

---

## 9. Conclusion & Readiness for Sub-Phase 2C

**Phase 2B is completely implemented, secured, data-safe, and fully tested.** 
The backend has complete master data management, teacher authorization scoping, and timetable collision detection.

The system is ready to proceed to **Sub-Phase 2C (Period-Wise Attendance Engine, Partial Unique Index & Atomic Bulk Save)** upon your approval.
