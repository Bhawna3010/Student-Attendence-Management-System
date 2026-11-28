# Phase 2E Step 5C — Frontend Export Integration & Admin Audit Console Implementation Plan

**Document Title:** Phase 2E Substep 5C: Frontend Export Integration & Admin Audit Console Implementation Specification  
**Document Version:** 1.2.0 (Targeted Safety Clarification Revision)  
**Date:** 2026-11-24  
**Target Environment:** React 19 | Vite 8.2.2 | Node.js v24.18.0 | Express 5.2.1 | MongoDB Atlas  
**Status:** **READ-ONLY PLANNING PROPOSAL — PENDING FORMAL USER APPROVAL**  
**File Path:** `docs/plans/phase-2e/PHASE_2E_STEP_5C_IMPLEMENTATION_PLAN.md`

---

## 1. Executive Summary & Architectural Context

With the successful completion and approval of **Substep 5A (Backend CSV Export Engine)** and **Substep 5B (Production Audit Logging Pipeline)**, all necessary backend REST endpoints, serialization utilities, streaming pipelines, and cryptographic verification algorithms are operational and verified on the isolated test database `student_attendance_test`.

**Substep 5C** is a **strictly frontend-focused implementation phase**. It bridges the backend capabilities into the user interface by delivering:
1. **Interactive CSV Export Actions** in `Reports.jsx` for Faculty and Administrators, with client-side 180-day range validation and omission of empty query parameters.
2. **Administrative Student Directory Export** in `Students.jsx` for Administrators only.
3. **Dedicated Admin Audit Console (`/audit-logs`)** in `AuditLogs.jsx` featuring real-time cryptographic chain integrity verification, advanced filtering, paginated audit traversal, and a dual-mode metadata inspection drawer (Structured Table + Raw JSON) with clipboard fallback and empty-state handling.
4. **Role-Based Routing & Navigation** integrating `/audit-logs` into `App.jsx` and `Dashboard.jsx`.

### Architectural Invariants & Safety Boundaries for Step 5C:
- **Non-Read-Only Nature of CSV Exports:** CSV export GET requests are **not** database-read-only operations. In `exportController.js`, successful CSV exports invoke `logBestEffortAuditEvent()` to record audit events (`EXPORT_PERIOD_ATTENDANCE`, `EXPORT_ATTENDANCE_SUMMARY`, etc.), appending new `AuditLog` records to the active database.
- **Strict Test Database Isolation:** All manual and automated export testing must target **exclusively** the isolated `student_attendance_test` database.
- **Production Database Prohibition:** Never execute CSV exports against production database `test` during Step 5C development, verification, or demonstration.
- **Production Chain Preservation:** Never attempt production audit-chain repair, backfill, re-anchoring, reconstruction, or sequence checkpointing. Preserve the existing production audit sequence gap 19–30 and do not create production sequence 53.
- **Zero Backend Changes:** No backend controllers, routes, models, or middleware will be modified.
- **Zero Database Schema Drift:** No Mongoose models or collections will be altered.
- **Zero Live Database Mutations during Planning:** No seed scripts, migrations, export endpoints, or database writes will be executed as part of planning.
- **Strict Role-Based Access Control (RBAC):** All audit-related routes and UI controls are restricted strictly to `admin`. Cross-role data leaks are blocked by both frontend guards and backend API authorization.

---

## 2. API Contract & Data Flow Reference

Step 5C consumes existing, fully verified backend endpoints:

```mermaid
flowchart TD
    subgraph Frontend_UI["Frontend Step 5C Components"]
        UI_Rep["Reports.jsx<br/>(Export Buttons & 180-Day Guard)"]
        UI_Stu["Students.jsx<br/>(Admin Export Button)"]
        UI_Audit["AuditLogs.jsx<br/>(Admin Audit Console & Drawer)"]
    end

    subgraph Backend_APIs["Verified Backend Endpoints (Step 5A & 5B)"]
        API_Exp1["GET /api/export/attendance/period-wise"]
        API_Exp2["GET /api/export/attendance/summary"]
        API_Exp3["GET /api/export/attendance/defaulters"]
        API_Exp4["GET /api/export/students/directory"]
        API_Audit_Verify["GET /api/audit-logs/verify-chain"]
        API_Audit_Query["GET /api/audit-logs?page=X&limit=Y"]
        API_Audit_Single["GET /api/audit-logs/:id"]
    end

    UI_Rep -->|Stream Download (Appends AuditLog)| API_Exp1
    UI_Rep -->|Stream Download (Appends AuditLog)| API_Exp2
    UI_Rep -->|Stream Download (Appends AuditLog)| API_Exp3
    UI_Stu -->|Admin Download (Appends AuditLog)| API_Exp4
    UI_Audit -->|Health Check (Read-Only)| API_Audit_Verify
    UI_Audit -->|Paginated Query (Read-Only)| API_Audit_Query
    UI_Audit -->|Inspect Drawer (Read-Only)| API_Audit_Single
```

### Backend Endpoint Summary:

| Action | HTTP Endpoint | Required Role | Query Parameters | Content-Type / Response Format | Backend Side-Effect |
|:---|:---|:---:|:---|:---|:---:|
| **Export Period Ledger** | `GET /api/export/attendance/period-wise` | `admin`, `teacher` | `classSectionId` (req), `subjectId`, `academicSessionId`, `startDate`, `endDate`, `status` | `text/csv; charset=utf-8` (Attachment stream) | **Appends AuditLog record (`EXPORT_PERIOD_ATTENDANCE`)** |
| **Export Class Summary** | `GET /api/export/attendance/summary` | `admin`, `teacher` | `classSectionId` (req), `subjectId`, `academicSessionId`, `startDate`, `endDate` | `text/csv; charset=utf-8` (Attachment stream) | **Appends AuditLog record (`EXPORT_ATTENDANCE_SUMMARY`)** |
| **Export Defaulters** | `GET /api/export/attendance/defaulters` | `admin`, `teacher` | `classSectionId` (req), `subjectId`, `academicSessionId`, `startDate`, `endDate` | `text/csv; charset=utf-8` (Attachment stream) | **Appends AuditLog record (`EXPORT_DEFAULTER_LIST`)** |
| **Export Directory** | `GET /api/export/students/directory` | `admin` strictly | `academicSessionId`, `classSectionId`, `departmentId`, `status` | `text/csv; charset=utf-8` (Attachment stream) | **Appends AuditLog record (`EXPORT_STUDENT_DIRECTORY`)** |
| **Verify Audit Chain** | `GET /api/audit-logs/verify-chain` | `admin` strictly | None | `application/json` (`{ verified, totalRecords, ... }`) | **Strictly Read-Only (Zero writes)** |
| **Query Audit Logs** | `GET /api/audit-logs` | `admin` strictly | `page`, `limit`, `action`, `entityType`, `actorRole`, `actorUserId`, `startDate`, `endDate` | `application/json` (`{ logs: [], pagination: {} }`) | **Strictly Read-Only (Zero writes)** |
| **Audit Log Detail** | `GET /api/audit-logs/:id` | `admin` strictly | Path `:id` | `application/json` (Full document + populated actor) | **Strictly Read-Only (Zero writes)** |

---

### 2.1 Mandatory Export-Testing Safety Protocol

Because CSV export GET endpoints invoke `logBestEffortAuditEvent()` upon successful completion, testing exports can modify database state by appending new audit records. The following strict protocol is mandatory:

1. **Non-Read-Only Nature of CSV Export Endpoints:**
   - CSV export GET endpoints (`/api/export/*`) are **not** database-read-only operations on the backend. When a CSV file streams successfully, `exportController.js` invokes `logBestEffortAuditEvent()`, which creates a new document in the `auditlogs` collection and advances the sequence number.
2. **Strict Test Database Whitelist (`student_attendance_test` only):**
   - All manual UI testing, browser verification, and automated tests involving CSV exports must target **only** the isolated `student_attendance_test` database.
3. **Pre-Test Backend Process Configuration Verification:**
   - Before executing any export test, the operator must verify that the active backend process is explicitly configured and connected to `student_attendance_test` (e.g. via startup logs or preflight checks). Do **not** rely solely on frontend URLs, ports, or assumptions.
4. **Absolute Prohibition of Production Database Testing:**
   - Never execute CSV export requests against the production database `test` during Step 5C development, testing, verification, or demonstration.
5. **No Production Audit-Chain Modifications:**
   - Never attempt production audit-chain repair, backfill, re-anchoring, reconstruction, or sequence checkpointing.
6. **Preservation of Historical Production Sequence Gap:**
   - The historical production sequence gap at 19–30 must remain untouched. Do not create production sequence 53.
7. **No Export Execution During Planning:**
   - No export endpoint may be triggered or executed as part of this documentation update or planning task.

---

## 3. Detailed Component Specifications

### 3.1 Feature 1: Reports Page CSV Export Integration & 180-Day Guard

#### Target Files:
- [`frontend/src/pages/Reports/Reports.jsx`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/frontend/src/pages/Reports/Reports.jsx)
- [`frontend/src/pages/Reports/Reports.css`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/frontend/src/pages/Reports/Reports.css)

#### UI Architecture & Layout:
1. **Export Toolbar**: Placed inside the `.report-summary` or immediately above `.analytics-section` when a report is loaded.
2. **Three Contextual Export Actions**:
   - **"📥 Export Detailed Ledger"**: Downloads the raw period-wise attendance records matching active filters.
   - **"📊 Export Summary CSV"**: Downloads the class summary (Total, Present, Late, Absent, Attended %, Recovery needed).
   - **"⚠️ Export Defaulters (<75%)"**: Downloads the defaulter watchlist with shortage percentages and required recovery lectures.

#### Approved Decision 1: 180-Day Export Limit & Pre-Flight Validation
- **Client-Side Date Span Calculation**:
  ```javascript
  const dateSpanDays = useMemo(() => {
    if (!startDate || !endDate) return 0;
    const start = new Date(startDate);
    const end = new Date(endDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return 0;
    const diffTime = end.getTime() - start.getTime();
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
  }, [startDate, endDate]);

  const isDateRangeExceeded = dateSpanDays > 180;
  const isDateRangeInvalid = dateSpanDays <= 0;
  ```
- **Preemptive UI Warning Banner**:
  - When `isDateRangeExceeded === true`, render an amber warning alert above the export buttons:
    > *"⚠️ Selected date range spans **{dateSpanDays} days**. Export queries are limited to a maximum of 180 days to prevent server thread overload. Please narrow your date range to proceed."*
  - When `isDateRangeInvalid === true` (`startDate > endDate`), render a red validation warning:
    > *"❌ Start date cannot be after end date."*
- **Button Disabled State**:
  - Export buttons are disabled when:
    1. No class section is selected (`!selectedClassId`).
    2. Date range exceeds 180 days (`isDateRangeExceeded`).
    3. Date range is invalid (`isDateRangeInvalid`).
    4. An export is currently streaming (`exportingType !== null`).
- **Omission of Empty Query Parameters & Descriptive Fallback Filenames**:
  ```javascript
  const handleExport = async (exportType) => {
    // 1. Client-side pre-flight validation
    if (!selectedClassId) {
      setExportError("Please select a Class Section before exporting.");
      return;
    }
    if (isDateRangeInvalid) {
      setExportError("Start date cannot be after end date.");
      return;
    }
    if (isDateRangeExceeded) {
      setExportError(`Date range (${dateSpanDays} days) exceeds the 180-day limit. Please narrow your date filter.`);
      return;
    }

    try {
      setExportingType(exportType);
      setExportError(null);

      // Explicitly omit empty string query parameters
      const params = new URLSearchParams({
        classSectionId: selectedClassId,
        ...(selectedSessionId && selectedSessionId.trim() ? { academicSessionId: selectedSessionId.trim() } : {}),
        ...(selectedSubjectId && selectedSubjectId.trim() ? { subjectId: selectedSubjectId.trim() } : {}),
        ...(startDate && startDate.trim() ? { startDate: startDate.trim() } : {}),
        ...(endDate && endDate.trim() ? { endDate: endDate.trim() } : {}),
      });

      // Supply highly descriptive fallback filenames (in case Content-Disposition is blocked by CORS)
      const dateSuffix = startDate && endDate ? `_${startDate}_to_${endDate}` : "";
      let endpoint = "/api/export/attendance/summary";
      let defaultFilename = `Class_Attendance_Summary_${selectedClassId}${dateSuffix}.csv`;

      if (exportType === "ledger") {
        endpoint = "/api/export/attendance/period-wise";
        defaultFilename = `Period_Attendance_Ledger_${selectedClassId}${dateSuffix}.csv`;
      } else if (exportType === "defaulters") {
        endpoint = "/api/export/attendance/defaulters";
        defaultFilename = `Defaulter_Watchlist_${selectedClassId}${dateSuffix}.csv`;
      }

      await downloadFile(`${API_BASE_URL}${endpoint}?${params.toString()}`, defaultFilename);
    } catch (err) {
      setExportError(err.message || "Failed to download export file.");
    } finally {
      setExportingType(null);
    }
  };
  ```
- **Backend Preservation Guarantee:** Backend enforcement (DoS guard rejecting requests spanning >180 days with HTTP 400 in `exportController.js`) remains 100% active and unaltered. Existing on-screen report analytics in `Reports.jsx` are not affected.

---

### 3.2 Feature 2: Admin-Only Students Directory CSV Export

#### Target Files:
- [`frontend/src/pages/Students/Students.jsx`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/frontend/src/pages/Students/Students.jsx)
- [`frontend/src/pages/Students/Students.css`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/frontend/src/pages/Students/Students.css)

#### UI Architecture & Layout:
1. **RBAC Guard**: Visible strictly when `isAdmin === true` (`currentUser?.role === "admin"`). Teachers cannot see or trigger this button.
2. **Placement**: Placed in the top action bar next to the "+ Add Student" button.
3. **Action Button**:
   - Label: `"📥 Export Directory (CSV)"`
   - Active state: Shows loading spinner when streaming (`"⏳ Exporting..."`).
4. **Descriptive Filename & Query Parameter Wiring**:
   ```javascript
   const handleExportDirectory = async () => {
     try {
       setExporting(true);
       const params = new URLSearchParams({
         ...(selectedClassFilter && selectedClassFilter !== "all" ? { classSectionId: selectedClassFilter } : {}),
         ...(formData.academicSessionId ? { academicSessionId: formData.academicSessionId } : {}),
         status: "Active",
       });
       const today = new Date().toISOString().split("T")[0];
       const defaultFilename = `Student_Directory_Export_${today}.csv`;
       await downloadFile(`${API_BASE_URL}/api/export/students/directory?${params.toString()}`, defaultFilename);
     } catch (err) {
       setFormError(err.message || "Failed to export student directory.");
     } finally {
       setExporting(false);
     }
   };
   ```
5. **Security & Privacy**:
   - Tooltip notes: *"Generates an administrative export containing student demographic details. All export actions are logged."*

---

### 3.3 Feature 3: Dedicated Admin Audit Console (`/audit-logs`)

#### Files to Create:
- `frontend/src/pages/AuditLogs/AuditLogs.jsx`
- `frontend/src/pages/AuditLogs/AuditLogs.css`

#### Component Structure & State Architecture:

```
┌────────────────────────────────────────────────────────────────────────┐
│                   AuditLogs.jsx Component Tree                         │
├────────────────────────────────────────────────────────────────────────┤
│ 1. Header (Title, Subtitle, Real-time Refresh CTA)                     │
│ 2. Cryptographic Chain Status Banner (Valid / Compromised / NetError)  │
│ 3. Filter Bar (Action, Entity, Role, Date Range, Reset)                │
│ 4. Audit Ledger Table (Sequence, Timestamp, Action, Actor, Target, UI) │
│ 5. Dual-Mode Metadata Drawer (Structured Table + Raw JSON, Copy CTA)   │
│ 6. Pagination Controls (Limit Selector, Prev/Next, Total Counts)       │
└────────────────────────────────────────────────────────────────────────┘
```

#### Detailed State Variables:
```javascript
// Verification state
const [chainStatus, setChainStatus] = useState(null); // { verified, totalRecords, latestSequence, ... }
const [verifyingChain, setVerifyingChain] = useState(true);
const [chainError, setChainError] = useState(null);

// Log data & pagination state
const [logs, setLogs] = useState([]);
const [totalLogs, setTotalLogs] = useState(0);
const [page, setPage] = useState(1);
const [limit, setLimit] = useState(50);
const [loadingLogs, setLoadingLogs] = useState(true);
const [error, setError] = useState(null);

// Filter states (omits empty strings when querying API)
const [actionFilter, setActionFilter] = useState("");
const [entityTypeFilter, setEntityTypeFilter] = useState("");
const [actorRoleFilter, setActorRoleFilter] = useState("");
const [startDate, setStartDate] = useState("");
const [endDate, setEndDate] = useState("");

// Inspection drawer state
const [selectedLog, setSelectedLog] = useState(null);
const [drawerMode, setDrawerMode] = useState("table"); // 'table' | 'json'
const [copiedJson, setCopiedJson] = useState(false);
```

---

## 4. Cryptographic Chain Verification UI & Failure State Machine

### 4.1 Strict Fail-Safe State Machine

To prevent any false sense of security, the UI enforces strict state demarcation:

```mermaid
stateDiagram-v2
    [*] --> Verifying: Page Mount or "Re-verify" clicked

    Verifying --> Valid: API HTTP 200 AND verified === true
    Verifying --> Compromised: API HTTP 200 AND verified === false
    Verifying --> NetworkError: HTTP 5xx / Network Failure / Catch block

    state Valid {
        [*] --> GreenShieldBanner
        GreenShieldBanner: "CRYPTOGRAPHIC AUDIT CHAIN: 100% VERIFIED"
        GreenShieldBanner: Shows verified records, latest sequence, key version
    }

    state Compromised {
        [*] --> RedAlertBanner
        RedAlertBanner: "CHAIN DISCONTINUITY / TAMPERING DETECTED"
        RedAlertBanner: Shows failure type, failed sequence, expected vs actual
    }

    state NetworkError {
        [*] --> AmberWarningBanner
        AmberWarningBanner: "COMMUNICATION FAILURE: UNABLE TO VERIFY CHAIN"
        AmberWarningBanner: Explicit advisory: "DO NOT ASSUME CHAIN IS INTACT"
    }
```

### 4.2 Security Rules for State Display:
1. **Never Render "Valid" on Network or API Error:**
   - Under **zero circumstances** may an error, timeout, non-200 HTTP response, or catch-block error render the Green Shield Valid banner.
   - The Green Shield banner requires strict evaluation:
     ```javascript
     const isValidChain = !verifyingChain && !chainError && chainStatus?.verified === true;
     ```
2. **Network Error State Display:**
   - Displays an Amber Warning Banner with a caution triangle:
     > *"⚠️ Communication Error: Unable to complete cryptographic chain verification. Reason: {chainError}. Do NOT assume the audit chain is valid until verification succeeds."*
   - Includes a prominent `"🔄 Retry Verification"` button.
3. **Compromised State Display:**
   - Displays a High-Alert Crimson Banner:
     - Violation Type: `chainStatus.type`
     - Discontinuity Sequence: `#{chainStatus.failedSequence}`
     - Event ID: `{chainStatus.failedEventId}`
     - Diagnostic details: `{chainStatus.error}`
     - Advisory: *"The cryptographic hash chain has detected sequence discontinuity or payload alteration. The audit ledger remains immutable and append-only."*

---

## 5. UI States: Loading, Empty, Error, and Pagination

### 5.1 Loading States
- **Chain Verification:** Shimmer pulse animation with text: *"Traversing cryptographic HMAC-SHA256 hash chain..."*.
- **Table Data:** 5 table skeleton rows rendering pulsing placeholders across all 6 columns.

### 5.2 Empty States
- When query returns 0 logs matching filters:
  - Clean illustration / icon (`📋`).
  - Message: *"No audit log entries found matching current filter criteria."*
  - Action Button: `"Clear Filters"` to reset filter state to default.

### 5.3 Error States
- Dismissible error banner rendering API error message.
- If response is `HTTP 401`: Clears `token` and `user` from `localStorage` and redirects to login `/`.
- If response is `HTTP 403`: Displays *"Access Denied: Administrative privileges required"* and redirects to `/dashboard`.

### 5.4 Pagination Specifications
- **Controls Bar:** Placed immediately below the audit table.
- **Page Size Dropdown:** Options for `25`, `50`, and `100` records per page.
- **Page Navigation:**
  - `« First`
  - `‹ Previous`
  - Current Page indicator: `Page {page} of {totalPages} ({totalLogs} total entries)`
  - `Next ›`
  - `Last »`
- Disabled state for buttons when on page 1 or last page.

---

## 6. Approved Decision 2: Dual-Mode Metadata Inspection Drawer

When an administrator clicks the **"Inspect"** button on an audit row:

```
┌────────────────────────────────────────────────────────────────────────┐
│                   METADATA INSPECTION DRAWER                           │
├────────────────────────────────────────────────────────────────────────┤
│ Header: Action Title | Sequence # | Timestamp | [✕ Close]              │
├────────────────────────────────────────────────────────────────────────┤
│ Identity: Actor Name (Email) | Role Pill | Actor ID                    │
│ Resource: Entity Type | Entity ID | Request ID                         │
│ Fingerprints: Previous Hash (hex) | Entry Hash (HMAC) | Key Version    │
├────────────────────────────────────────────────────────────────────────┤
│ View Mode Switch:  [ 📊 Structured Table ]   [ { } Raw JSON ]          │
│ Action CTA:        [ 📋 Copy JSON ]                                    │
├────────────────────────────────────────────────────────────────────────┤
│ Content Area:                                                          │
│  - Table Mode: Key-Value rows with nested object support & pills       │
│  - JSON Mode:  Syntax-highlighted, formatted canonical JSON block      │
│  - Redaction:  Any sensitive key shows amber [REDACTED] pill           │
│  - Empty State: Displays clean message if metadata is null or empty    │
└────────────────────────────────────────────────────────────────────────┘
```

### Detailed Drawer Capabilities:

1. **Two Distinct Viewing Modes**:
   - **Mode A: Structured Key-Value Table (`drawerMode === 'table'`):**
     - Formats metadata keys as human-readable labels.
     - Renders primitive values clearly.
     - Nested objects and arrays rendered as indented sub-tables or tags.
     - Values marked `"[REDACTED]"` rendered as prominent amber safety badges (`🛡️ REDACTED`).
   - **Mode B: Raw JSON (`drawerMode === 'json'`):**
     - Renders formatted, indented JSON (`JSON.stringify(selectedLog.metadata, null, 2)`).
     - Displayed in a dark-themed monospaced code container with line numbers and overflow scroll.
2. **Prominent "📋 Copy JSON" Button with Insecure Context Fallback**:
   - Copies the full canonical log record (including sequence, hashes, action, actor, and sanitized metadata) to the system clipboard.
   - Protected against environments where `navigator.clipboard` or `writeText` is undefined (e.g. plain HTTP over local network IP addresses or browser sandboxes):
     ```javascript
     const handleCopyJson = async () => {
       if (!selectedLog) return;
       const jsonStr = JSON.stringify(selectedLog, null, 2);

       if (navigator?.clipboard?.writeText) {
         try {
           await navigator.clipboard.writeText(jsonStr);
           setCopiedJson(true);
           setTimeout(() => setCopiedJson(false), 2000);
           return;
         } catch (clipErr) {
           console.warn("navigator.clipboard.writeText failed, using fallback", clipErr);
         }
       }

       // Fallback for insecure context or unsupported clipboard API
       try {
         const textarea = document.createElement("textarea");
         textarea.value = jsonStr;
         textarea.style.position = "fixed";
         textarea.style.opacity = "0";
         document.body.appendChild(textarea);
         textarea.select();
         document.execCommand("copy");
         document.body.removeChild(textarea);
         setCopiedJson(true);
         setTimeout(() => setCopiedJson(false), 2000);
       } catch (fallbackErr) {
         console.error("Clipboard copy failed entirely", fallbackErr);
       }
     };
     ```
3. **Empty / Null Metadata Rendering**:
   - If `!selectedLog.metadata || Object.keys(selectedLog.metadata).length === 0`:
     - Render a centered, styled information box:
       > *"ℹ️ No additional payload metadata recorded for this event."*
     - Prevents rendering an awkward empty table or blank code container.
4. **Sensitive-Data Redaction Preservation (Security Invariant)**:
   - The drawer **strictly preserves** the redactions produced by `sanitizeAuditMetadata`.
   - Under **zero circumstances** does the drawer expose passwords, password hashes, JWTs, API keys, or authorization tokens.
   - The frontend never attempts to un-redact or reverse `"[REDACTED]"` strings.

---

## 7. Role-Based Access Control (RBAC), Security & Route Protection

### 7.1 Multi-Tier Access Defense

```
                       [ Incoming User Request ]
                                   │
                                   ▼
                   [ Frontend Router (App.jsx) ]
                     Is user authenticated?
                     Does user.role === "admin"?
                                   │
                     ┌─────────────┴─────────────┐
                     │                           │
                    NO                          YES
                     │                           │
                     ▼                           ▼
          [ Redirect to /dashboard ]   [ Render AuditLogs.jsx ]
          Blocked at Client Boundary             │
                                                 ▼
                                     [ Backend API Request ]
                                     GET /api/audit-logs/*
                                     Authorization: Bearer <token>
                                                 │
                                                 ▼
                                     [ authorize("admin") ]
                                       HTTP 403 if teacher/student
                                       HTTP 401 if missing token
                                       HTTP 405 on POST/PUT/DELETE
```

### 7.2 Non-Admin Access Denial Verification:
- **Frontend Route Protection:**
  [`frontend/src/App.jsx`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/frontend/src/App.jsx) encapsulates `/audit-logs` strictly within `<ProtectedRoute allowedRoles={["admin"]} />`:
  - Teachers and Students navigating to `/audit-logs` are intercepted and redirected to `/dashboard`.
  - Unauthenticated users are redirected to `/`.
- **Backend API Authorization:**
  [`backend/routes/auditLogRoutes.js`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/routes/auditLogRoutes.js) enforces `authorize("admin")` at router-level:
  - Any direct curl, Postman, or script request by a non-admin receives `HTTP 403 Forbidden`.
  - Missing token receives `HTTP 401 Unauthorized`.
  - Any mutation attempt (`POST`, `PUT`, `PATCH`, `DELETE`) receives `HTTP 405 Method Not Allowed`.
- **Navigation Containment:**
  `Dashboard.jsx` renders the `"📜 Audit Logs"` sidebar link and quick action card **exclusively** when `isAdmin === true`.

### 7.3 Export Authentication & Scoping Verification:
- All CSV download requests pass the user's JWT bearer token via `Authorization: Bearer ${token}`.
- Backend authorization is strictly preserved:
  - Student directory export (`/api/export/students/directory`) requires `admin` (`HTTP 403` for teachers/students).
  - Teacher attendance exports (`/api/export/attendance/*`) are scoped exclusively to active `TeacherAssignment` records; unauthorized cross-class export attempts return `HTTP 403`.

---

## 8. Shared Streaming Download Helper (`frontend/src/utils/api.js`)

A reusable, memory-safe download utility is added to `frontend/src/utils/api.js`:

```javascript
/**
 * Streams a binary/CSV file download from an authenticated API endpoint.
 *
 * @param {string} url Fully qualified URL with query parameters
 * @param {string} fallbackFilename Default filename used when Content-Disposition is absent or blocked by CORS
 * @returns {Promise<void>}
 */
export async function downloadFile(url, fallbackFilename) {
  const token = localStorage.getItem("token");
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  const response = await fetch(url, { method: "GET", headers });

  if (!response.ok) {
    let errorMessage = `Download failed with HTTP ${response.status}`;
    try {
      const errJson = await response.json();
      if (errJson.message) errorMessage = errJson.message;
    } catch {
      // Fallback to generic status text
    }
    throw new Error(errorMessage);
  }

  // Parse filename from Content-Disposition header if exposed; otherwise use descriptive fallbackFilename
  let filename = fallbackFilename;
  const disposition = response.headers.get("Content-Disposition");
  if (disposition && disposition.includes("filename=")) {
    const match = disposition.match(/filename=["']?([^"';]+)["']?/);
    if (match && match[1]) {
      filename = match[1].trim();
    }
  }

  const blob = await response.blob();
  const blobUrl = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(blobUrl);
}
```

---

## 9. Responsive UI & Accessibility (a11y) Specifications

1. **Responsive Viewport Breakpoints**:
   - **Desktop (>1024px):** Full multi-column table layout, inline filter bar, right-docked metadata drawer.
   - **Tablet (768px – 1024px):** 2-row filter bar, horizontally scrollable table with sticky sequence column.
   - **Mobile (<768px):** Collapsible filter accordion, card-based audit stream layout, full-screen metadata dialog.
2. **Accessibility Standards (WCAG 2.1 AA)**:
   - High-contrast text labels matching institutional theme.
   - All interactive controls have accessible ARIA labels (`aria-label="Export Detailed Ledger"`, `aria-label="Verify Cryptographic Chain"`).
   - Modal drawer traps focus, supports `Escape` key dismissal, and sets `aria-modal="true"`.
   - Color is never the sole indicator of state: Badges combine color with icons and descriptive text (e.g. `✅ VALID`, `🚨 FAILED`, `⚠️ COMM ERROR`).

---

## 10. Quality Assurance & Verification Strategy

### 10.1 Static Analysis & Build Verification
1. **Frontend Linting**:
   - Command: `npm --prefix frontend run lint`
   - Target: **0 errors, 0 warnings**.
2. **Production Bundle Compilation**:
   - Command: `npm --prefix frontend run build`
   - Target: Clean Vite production build, 0 compilation warnings.

### 10.2 Manual Verification Test Scenarios (Step 5C Verification Matrix)

> **SAFETY NOTICE:** All test scenarios involving CSV exports (TC-5C-01 through TC-5C-06) must target **exclusively** the isolated `student_attendance_test` database. Verification against the production database `test` is strictly forbidden.

| Test ID | Test Scenario | Actor | Expected Result |
|:---:|:---|:---:|:---|
| **TC-5C-01** | Export Period Attendance CSV from Reports | Admin / Teacher | CSV streams and downloads with correct RFC 4180 headers; descriptive filename used; appends audit record in test DB. |
| **TC-5C-02** | Export Defaulter Watchlist CSV from Reports | Admin / Teacher | CSV downloads containing only students with `<75%` attendance; recovery lectures column populated. |
| **TC-5C-03** | 180-Day Limit Warning & Button Disable | Admin / Teacher | Date range spanning >180 days renders amber warning banner; export buttons are disabled. |
| **TC-5C-04** | Invalid Date Range Validation | Admin / Teacher | Setting `startDate > endDate` renders red error banner; export buttons are disabled. |
| **TC-5C-05** | Teacher Export Scoping Verification | Teacher | Attempting to export an unassigned class is rejected with HTTP 403; UI displays clean error alert. |
| **TC-5C-06** | Admin Student Directory CSV Export | Admin | CSV downloads complete roster with academic sessions, class sections, and enrollment dates. |
| **TC-5C-07** | Student Directory Export Hidden from Faculty | Teacher | Teacher loads `/students`; "Export Directory" button is completely absent from DOM. |
| **TC-5C-08** | Real-Time Chain Verification (Valid Chain) | Admin | Admin loads `/audit-logs`; green shield banner displays `100% Verified`, matching latest sequence. |
| **TC-5C-09** | Chain Verification Network Error Handling | Admin | Server offline or network error renders amber communication warning; never claims valid chain. |
| **TC-5C-10** | Metadata Inspection Drawer (Dual Mode) | Admin | "Inspect" opens drawer; toggle switches between Structured Table and Raw JSON; "Copy JSON" works. |
| **TC-5C-11** | Sensitive Data Redaction in Drawer | Admin | Inspected logs render `[REDACTED]` pills for sensitive fields; zero credentials exposed. |
| **TC-5C-12** | Route Protection Verification | Teacher / Student | Navigating directly to `/audit-logs` triggers immediate redirect to `/dashboard`. |

---

## 11. Exact Files to Create and Modify

```
Student_Attendence_Management_System/
├── frontend/
│   ├── src/
│   │   ├── utils/
│   │   │   └── api.js                       <-- [MODIFIED 1/7] Add downloadFile helper with descriptive fallback
│   │   ├── pages/
│   │   │   ├── Reports/
│   │   │   │   ├── Reports.jsx              <-- [MODIFIED 2/7] Add 3 CSV export buttons, 180-day guard & query sanitizer
│   │   │   │   └── Reports.css              <-- [MODIFIED 3/7] Style export toolbar & 180-day warning banner
│   │   │   ├── Students/
│   │   │   │   ├── Students.jsx             <-- [MODIFIED 4/7] Add Admin-only directory export button
│   │   │   │   └── Students.css             <-- [MODIFIED 5/7] Style directory export button
│   │   │   ├── AuditLogs/
│   │   │   │   ├── AuditLogs.jsx            <-- [NEW FILE 1/2] Admin audit console & dual-mode drawer (with copy fallback)
│   │   │   │   └── AuditLogs.css            <-- [NEW FILE 2/2] Audit console styling & animations
│   │   │   └── Dashboard/
│   │   │       └── Dashboard.jsx            <-- [MODIFIED 6/7] Add Admin sidebar link & quick card
│   │   └── App.jsx                          <-- [MODIFIED 7/7] Register /audit-logs protected route
```

### Complete File Inventory:

- **New Files to Create (2 files):**
  1. [`frontend/src/pages/AuditLogs/AuditLogs.jsx`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/frontend/src/pages/AuditLogs/AuditLogs.jsx)
  2. [`frontend/src/pages/AuditLogs/AuditLogs.css`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/frontend/src/pages/AuditLogs/AuditLogs.css)

- **Existing Files to Modify (7 files):**
  1. [`frontend/src/utils/api.js`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/frontend/src/utils/api.js) — Add `downloadFile` streaming helper with descriptive fallback filename support.
  2. [`frontend/src/pages/Reports/Reports.jsx`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/frontend/src/pages/Reports/Reports.jsx) — Add export button group, 180-day date calculation, warning banner, parameter sanitizer, and download handlers.
  3. [`frontend/src/pages/Reports/Reports.css`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/frontend/src/pages/Reports/Reports.css) — Styling for export toolbar and date range alert banners.
  4. [`frontend/src/pages/Students/Students.jsx`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/frontend/src/pages/Students/Students.jsx) — Add Admin-only directory export button and download handler.
  5. [`frontend/src/pages/Students/Students.css`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/frontend/src/pages/Students/Students.css) — Styling for directory export button.
  6. [`frontend/src/pages/Dashboard/Dashboard.jsx`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/frontend/src/pages/Dashboard/Dashboard.jsx) — Add Admin sidebar link and quick action card for `/audit-logs`.
  7. [`frontend/src/App.jsx`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/frontend/src/App.jsx) — Register `/audit-logs` protected route within Admin route block.

- **Backend Files Modified:** **ZERO.**
- **Database Collections / Documents Modified during Planning:** **ZERO.**

---

## 12. Step-by-Step Implementation Sequence

```
[ Step 1: Add downloadFile helper with fallback filenames in api.js ]
                                 │
                                 ▼
[ Step 2: Implement CSV export buttons, 180-day guard & query sanitizer in Reports.jsx & Reports.css ]
                                 │
                                 ▼
[ Step 3: Implement Admin Directory export in Students.jsx & Students.css ]
                                 │
                                 ▼
[ Step 4: Author AuditLogs.jsx & AuditLogs.css (with dual-mode drawer & clipboard fallback) ]
                                 │
                                 ▼
[ Step 5: Register /audit-logs in App.jsx & Dashboard.jsx ]
                                 │
                                 ▼
[ Step 6: Execute frontend linting & production build verification ]
                                 │
                                 ▼
[ Step 7: Author Step 5C Implementation & Verification Report ]
```

---

## 13. Rollback & Contingency Strategy

Because Step 5C is strictly confined to frontend components without database mutations or backend changes:

1. **Full Rollback via Git:**
   ```powershell
   git checkout -- frontend/src/utils/api.js frontend/src/pages/Reports/Reports.jsx frontend/src/pages/Reports/Reports.css frontend/src/pages/Students/Students.jsx frontend/src/pages/Students/Students.css frontend/src/pages/Dashboard/Dashboard.jsx frontend/src/App.jsx
   Remove-Item -Recurse -Force frontend/src/pages/AuditLogs
   ```
2. **Component-Level Isolation:**
   - If `AuditLogs.jsx` requires adjustments while CSV export buttons are functional, commenting out the route in `App.jsx` cleanly disables the Audit Console with zero impact on the rest of the application.
3. **Zero Database Risk:**
   - No database rollback script is required because no database records or schemas are touched during Step 5C.

---

## 14. Unresolved Questions, Critical Risks & Required Approvals

### 14.1 Status of Previous Design Questions
- **Question 1 (180-Day Export Limit):** **RESOLVED.** User approved client-side 180-day calculation, warning banner display, button disabling, and pre-flight validation. Backend enforcement remains active.
- **Question 2 (Metadata Drawer View Modes):** **RESOLVED.** User approved dual viewing modes (Structured Key-Value Table and Raw JSON) with Copy JSON button and strict preservation of sensitive data redaction.

### 14.2 Remaining Critical Risks & Mitigations
1. **Production Audit Gap Transparency (CRITICAL RISK ⚠️):**
   - *Risk:* If this Audit Console is deployed against the live production database (`test`), the real-time cryptographic verification banner will report `verified: false` because sequences 19–30 were destroyed during historical testing prior to Step 5B remediation.
   - *Mitigation:* The UI will handle this failure gracefully as an expected historical gap without crashing. The banner will report that a sequence gap was detected. No automated repair, backfill, or checkpointing will be executed.
2. **CSV Export Side-Effect Risk (CRITICAL RISK ⚠️):**
   - *Risk:* Calling CSV export endpoints invokes `logBestEffortAuditEvent()`, creating a new audit record in the active database.
   - *Mitigation:* The Mandatory Export-Testing Safety Protocol (Section 2.1) strictly forbids executing export tests against the production database `test`. All export testing must target exclusively `student_attendance_test`.
3. **Mobile Browser Streaming Timeouts:**
   - *Risk:* Very large attendance ledgers (>10,000 rows) on slow mobile connections could time out.
   - *Mitigation:* The backend utilizes Mongoose QueryCursors with immediate header dispatch, ensuring the browser receives chunked stream bytes within 50ms of request arrival.

### 14.3 Required Approvals Checklist
Implementation will **NOT** begin until the following explicit authorizations are granted:

- [ ] **Approval 1:** Approval of this revised technical specification ([PHASE_2E_STEP_5C_IMPLEMENTATION_PLAN.md](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/docs/plans/phase-2e/PHASE_2E_STEP_5C_IMPLEMENTATION_PLAN.md), Version 1.2.0).
- [ ] **Approval 2:** Authorization to edit the **7** target frontend files (`api.js`, `Reports.jsx`, `Reports.css`, `Students.jsx`, `Students.css`, `Dashboard.jsx`, `App.jsx`).
- [ ] **Approval 3:** Authorization to create the new `frontend/src/pages/AuditLogs/` directory and components (`AuditLogs.jsx`, `AuditLogs.css`).
- [ ] **Approval 4:** Formal acknowledgment of the **Mandatory Export-Testing Safety Protocol** (Section 2.1), affirming that all export testing will target exclusively `student_attendance_test`, and that the production database audit chain remains untouched with zero attempt to repair or backfill sequences 19–30.
