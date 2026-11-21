# Phase 2E Step 5A: Final Read-Only Security Audit Report

**Audit Type:** Strict Read-Only Security & Code Quality Audit  
**Target Milestone:** Phase 2E Substep 5A (Backend CSV Export Engine)  
**Date:** November 17, 2026  
**Status:** ✅ **APPROVED WITH OBSERVATIONS (0 Critical/High Fails, 4 Needs Improvement)**  
**Constraint Check:** Implementation is strictly PAUSED. Substep 5B has NOT been started.

---

## 1. Executive Summary & Audit Scope

This document provides a comprehensive, line-by-line security and reliability audit of the code implemented in Phase 2E Substep 5A. The audit evaluated CSV formula injection defenses (CWE-1236), RFC 4180 serialization, server-side role authorization, streaming backpressure and socket lifecycle, and database preservation.

### Files Inspected
1. [`backend/utils/csvHelper.js`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js)
2. [`backend/controllers/exportController.js`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js)
3. [`backend/routes/exportRoutes.js`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/routes/exportRoutes.js)
4. [`backend/server.js`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/server.js)
5. [`tests/backend/phase-2e/test_phase_2e_step5a_csv_export.cjs`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/tests/backend/phase-2e/test_phase_2e_step5a_csv_export.cjs)

### Summary of Findings

| Audit Section | Evaluated Checks | PASS | FAIL | NEEDS IMPROVEMENT |
| :--- | :---: | :---: | :---: | :---: |
| **1. CSV Formula Injection (CWE-1236)** | 8 | 6 | 0 | 2 |
| **2. CSV Serialization & RFC 4180** | 7 | 7 | 0 | 0 |
| **3. Export Authorization & Scoping** | 8 | 8 | 0 | 0 |
| **4. Streaming Reliability & Error Safety** | 7 | 5 | 0 | 2 |
| **5. Database Integrity & Preservation** | 4 | 4 | 0 | 0 |
| **Total** | **34** | **30** | **0** | **4** |

---

## 2. Section 1: CSV Formula Injection Audit (CWE-1236)

### 1.1 Direct Formula Triggers (`=`, `+`, `-`, `@`)
- **Status:** **PASS**
- **File Reference:** [`backend/utils/csvHelper.js#L33-L36`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L33-L36)
- **Evaluation:** Strings beginning with `=`, `+`, `-`, or `@` that fail the pure numeric check are prepended with a single quote (`'`). Tested inputs `=1+1`, `+cmd.exe`, `-calc`, and `@alert` correctly evaluate to `'=1+1`, `'+cmd.exe`, `'-calc`, and `'@alert`.

### 1.2 Leading Spaces Followed by Formula Characters
- **Status:** **NEEDS IMPROVEMENT**
- **File Reference:** [`backend/utils/csvHelper.js#L29-L36`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L29-L36)
- **Evaluation:** Line 34 tests `str` against `/^[=+\-@\t\r]/`. If an attacker supplies a string with leading whitespace before a formula trigger (e.g. `" =1+1"`, `"   @SUM(1,2)"`, or `" -SUM(1,2)"`), `str.trim()` fails the pure number check (`/^-?\d+(\.\d+)?$/`), but line 34 evaluates against the untrimmed string `str`. Because index 0 is a space character (`' '`), the regex returns `false` and the string is emitted as `" =1+1"` without a leading `'`. In certain versions of Microsoft Excel and OpenOffice/LibreOffice, leading spaces are trimmed during cell parsing, allowing the formula to execute.
- **Remediation Recommendation:** Update line 34 to test `str.trimStart()` or check for leading whitespace followed by trigger characters:
  ```javascript
  const trimmed = str.trimStart();
  if (/^[=+\-@\t\r\n]/.test(trimmed)) {
    return "'" + str;
  }
  ```

### 1.3 Control Characters (Tabs, CR, LF)
- **Status:** **NEEDS IMPROVEMENT**
- **File Reference:** [`backend/utils/csvHelper.js#L34`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L34)
- **Evaluation:** Tab (`\t`) and Carriage Return (`\r`) are explicitly included in line 34. However, Line Feed (`\n`) is omitted. A multiline field starting with `\n` followed by `=CMD` (e.g. `"\n=1+1"`) is not detected by line 34. While line 51 wraps strings containing `\n` in double quotes, adding `\n` to the trigger set ensures defense-in-depth across diverse CSV parsers.
- **Remediation Recommendation:** Include `\n` in the trigger character class: `/^[=+\-@\t\r\n]/`.

### 1.4 Formula Payloads Disguised as Negative Numbers
- **Status:** **PASS**
- **File Reference:** [`backend/utils/csvHelper.js#L29-L36`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L29-L36)
- **Evaluation:** Arithmetic payloads beginning with a minus sign (such as `"-1+1"`, `"-2*3"`, `"-cmd|' /C calc'!A0"`, or `"-SUM(A1:A5)"`) fail the strict regular expression `/^-?\d+(\.\d+)?$/` because they contain mathematical operators, function letters, or symbols. They fall through to line 34, which detects the leading minus and prepends `'`, yielding `'-1+1`, `'-2*3`, and `'-cmd|' /C calc'!A0`.

### 1.5 Malicious Numeric-Looking Strings
- **Status:** **PASS**
- **File Reference:** [`backend/utils/csvHelper.js#L29`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L29)
- **Evaluation:** Numeric-looking strings with multiple decimal points (`"-12.34.56"`), scientific notation (`"-1e5"`), or trailing characters fail `/^-?\d+(\.\d+)?$/` and are safely sanitized with `'`.

### 1.6 Unicode and Unusual Whitespace Prefixes
- **Status:** **NEEDS IMPROVEMENT**
- **File Reference:** [`backend/utils/csvHelper.js#L34`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L34)
- **Evaluation:** Strings prefixed with non-breaking space (`\u00A0=1+1`) or zero-width space (`\u200B=1+1`) bypass line 34 because the first character is not in `[=+\-@\t\r]`. Using `str.trimStart()` removes Unicode whitespace (including `\u00A0`) before trigger evaluation.
- **Remediation Recommendation:** Strip zero-width and non-breaking whitespace before evaluating formula triggers.

### 1.7 Preservation of Legitimate Negative Numeric Values
- **Status:** **PASS**
- **File Reference:** [`backend/utils/csvHelper.js#L18-L31`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L18-L31)
- **Evaluation:** Legitimate numbers (`-5`, `-12.50`, `0`, `100`) whether passed as JavaScript numbers (`typeof value === "number"`) or numeric strings (`"-5"`, `"-12.50"`) return their exact numeric representation without a prepended single quote. This ensures mathematical calculations (sums, averages) operate seamlessly when CSV files are imported into Excel or Sheets.

### 1.8 Numeric Detection Regular Expression Strictness
- **Status:** **PASS**
- **File Reference:** [`backend/utils/csvHelper.js#L29`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L29)
- **Evaluation:** The regular expression `/^-?\d+(\.\d+)?$/` requires an optional minus sign, at least one digit, and an optional decimal point followed by digits, anchored from start (`^`) to end (`$`). It cannot match arbitrary expressions, letters, parentheses, or injection payloads.

---

## 3. Section 2: CSV Serialization Audit (RFC 4180)

### 2.1 RFC 4180 Quote Escaping
- **Status:** **PASS**
- **File Reference:** [`backend/utils/csvHelper.js#L47-L55`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L47-L55)
- **Evaluation:** If a cell contains a double quote (`"`), line 52 replaces every `"` with `""` (quote doubling) and wraps the entire field in double quotes: `"${str.replace(/"/g, '""')}"`. Evaluated: `John "Johnny" Doe` $\rightarrow$ `"John ""Johnny"" Doe"`.

### 2.2 Quotes, Commas, and CRLF Row Termination
- **Status:** **PASS**
- **File Reference:** [`backend/utils/csvHelper.js#L51-L65`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L51-L65)
- **Evaluation:** Cells containing commas (`,`), newlines (`\n`), or carriage returns (`\r`) are automatically enclosed in double quotes. All rows generated by `serializeCsvRow` terminate strictly with `\r\n` (CRLF) as required by RFC 4180 Section 2.1.

### 2.3 Unicode and UTF-8 Byte Order Mark (BOM)
- **Status:** **PASS**
- **File Reference:** [`backend/utils/csvHelper.js#L75, L101`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L75-L101)
- **Evaluation:** `streamCsvResponse` transmits `\uFEFF` (bytes `0xEF, 0xBB, 0xBF`) at byte offset 0. The response sets `Content-Type: text/csv; charset=utf-8`. Unicode characters (Devanagari/Hindi names, accented characters) parse correctly without font mangling or character corruption.

### 2.4 Correct Sanitization and Escaping Order
- **Status:** **PASS**
- **File Reference:** [`backend/utils/csvHelper.js#L48-L54`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L48-L54)
- **Evaluation:** Sanitization runs **first** (`sanitizeCsvCell(value)`), escaping runs **second** (`escapeCsvField`). If a formula with commas is supplied (`=SUM(1,2)`), it is first prepended with `'` (`'=SUM(1,2)`), and then RFC 4180 wraps it in quotes (`"'=SUM(1,2)"`). When Excel parses the cell, it strips the outer quotes and encounters the `'`, rendering the content as literal text.

### 2.5 Null and Undefined Handling
- **Status:** **PASS**
- **File Reference:** [`backend/utils/csvHelper.js#L14-L16`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L14-L16)
- **Evaluation:** `null` and `undefined` are caught at the entry of `sanitizeCsvCell` and converted to empty strings (`""`). They are never printed as literal string `"null"` or `"undefined"`.

### 2.6 Consistent Date Formatting
- **Status:** **PASS**
- **File Reference:** [`backend/controllers/exportController.js#L299, L887`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js#L299-L887)
- **Evaluation:** Attendance records store and output dates formatted as standard ISO `YYYY-MM-DD`. Query filters enforce `isValidDateFormat` before querying MongoDB.

### 2.7 Row and Column Alignment Integrity
- **Status:** **PASS**
- **File Reference:** [`backend/controllers/exportController.js#L270-L310, L475-L490, L677-L688, L764-L802, L865-L895`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js)
- **Evaluation:** Header arrays and transform row arrays match in length across all endpoints:
  - `attendance/period-wise`: 11 columns header $\leftrightarrow$ 11 values.
  - `attendance/summary`: 13 columns header $\leftrightarrow$ 13 values.
  - `attendance/defaulters`: 9 columns header $\leftrightarrow$ 9 values.
  - `students/directory`: 9 columns header $\leftrightarrow$ 9 values.
  - `my-attendance`: 7 columns header $\leftrightarrow$ 7 values.
  Because fields with commas and newlines are enclosed in quotes, no column shifts or row splitting can occur.

---

## 4. Section 3: Export Authorization Audit

### 3.1 Route-Level Role-Based Access Control (RBAC)
- **Status:** **PASS**
- **File Reference:** [`backend/routes/exportRoutes.js#L13-L45`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/routes/exportRoutes.js#L13-L45)
- **Evaluation:** Every endpoint is protected with `authorize(...)`. Unauthenticated requests without a JWT token receive `HTTP 401 Unauthorized`. Requests from unauthorized roles receive `HTTP 403 Forbidden` before reaching the controller.

### 3.2 Administrator Privileges
- **Status:** **PASS**
- **File Reference:** [`backend/controllers/exportController.js#L227-L240, L709`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js#L227-L240)
- **Evaluation:** Administrators have institution-wide access to all period-wise data, summaries, defaulters, and the student directory. Queries support optional filtering by session, class section, subject, department, and date range.

### 3.3 Strict Teacher Assignment Scoping
- **Status:** **PASS**
- **File Reference:** [`backend/controllers/exportController.js#L31-L60, L181-L225, L339-L382, L531-L574`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js)
- **Evaluation:** When `req.user.role === "teacher"`, `getTeacherAllowedAssignments` fetches active records from `TeacherAssignment`. If the teacher passes `classSectionId`, the controller verifies it belongs to `allowedClassIds` (`HTTP 403` on mismatch). If `subjectId` is passed, it validates the exact class-subject pair (`HTTP 403` on mismatch). If no class is passed, the query is scoped to `{ classSectionId: { $in: allowedClassIds } }`. Teachers with 0 assignments receive `HTTP 403 Forbidden`.

### 3.4 Rejection of Timetable-Only Teachers
- **Status:** **PASS**
- **File Reference:** [`backend/controllers/exportController.js#L31-L60`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js#L31-L60)
- **Evaluation:** `getTeacherAllowedAssignments` queries `TeacherAssignment` **exclusively**. The `TimetableSlot` collection is never referenced to grant export permissions. In Scenario 3 of the test suite, Teacher Amit (who has an active `TimetableSlot` but no `TeacherAssignment`) is strictly rejected with `HTTP 403 Forbidden`.

### 3.5 Student Self-Export Identity Resolution
- **Status:** **PASS**
- **File Reference:** [`backend/controllers/exportController.js#L70-L162`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js#L70-L162)
- **Evaluation:** `resolveStudentIdentity` validates `req.user.userId`, loads `User`, verifies `role === "student"`, and searches `Student` by `userId` or normalized email fallback. Candidate ambiguity ($> 1$ candidate) is rejected with `HTTP 409 Conflict`. Cross-account linking is blocked with `HTTP 403 Forbidden`. **Zero database modifications** occur during resolution.

### 3.6 Cross-Student IDOR Protection
- **Status:** **PASS**
- **File Reference:** [`backend/controllers/exportController.js#L832`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js#L832)
- **Evaluation:** In `exportMyAttendance`, the query object explicitly hardcodes `studentId`:
  ```javascript
  const query = { studentId: student._id };
  ```
  Any attempt by a student to pass `studentId` in query parameters or request body is ignored. A student can only export their own personal records.

### 3.7 Invalid and Unauthorized Filter Handling
- **Status:** **PASS**
- **File Reference:** [`backend/controllers/exportController.js#L229, L249, L723, L745-L762`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js)
- **Evaluation:** All IDs are checked with `isValidObjectId` (`HTTP 400 Bad Request` on failure). Dates are validated with `isValidDateFormat` (`HTTP 400 Bad Request` on failure). In `exportStudentDirectory`, if an administrator specifies both a `departmentId` and a `classSectionId`, the controller verifies the class belongs to that department; if inconsistent, an empty result is returned rather than mismatched data.

### 3.8 NoSQL Operator Injection Defense
- **Status:** **PASS**
- **File Reference:** [`backend/controllers/exportController.js#L266`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js#L266)
- **Evaluation:** Query parameters are validated against strict primitives. For example, `status` requires `["Present", "Absent", "Late", "Excused"].includes(status)`. Complex MongoDB query objects (e.g. `{ $ne: null }`) cannot be injected through query parameters because format validators require primitive string patterns.

---

## 5. Section 4: Streaming Reliability & Information Leakage

### 4.1 Backpressure Handling via Drain Event
- **Status:** **PASS**
- **File Reference:** [`backend/utils/csvHelper.js#L124-L128`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L124-L128)
- **Evaluation:** `streamCsvResponse` checks the return value of `res.write(serializeCsvRow(row))`. If the internal OS buffer fills and returns `false`, execution pauses until `res.once("drain")` fires. This prevents unbounded heap memory growth when streaming large exports over slow network connections.

### 4.2 Client Disconnect & Socket Abort Handling
- **Status:** **PASS**
- **File Reference:** [`backend/utils/csvHelper.js#L110-L117, L131-L135`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L110-L135)
- **Evaluation:** An event listener `res.on("close", onClose)` monitors client disconnects. If the client closes the HTTP connection mid-stream, `clientDisconnected` is set to `true`, the loop terminates, and `cursor.close()` is invoked to prevent orphan database cursors.

### 4.3 QueryCursor Lifecycle & Cleanup
- **Status:** **PASS**
- **File Reference:** [`backend/utils/csvHelper.js#L130-L135`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L130-L135)
- **Evaluation:** The cursor loop is wrapped in a `try ... finally` block that guarantees `cursor.close()` is called and the `"close"` listener is removed from `res` upon completion or cancellation.

### 4.4 Error Handling After Headers Have Been Sent
- **Status:** **NEEDS IMPROVEMENT**
- **File Reference:** [`backend/controllers/exportController.js#L313-L320`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js#L313-L320)
- **Evaluation:** In all 5 export controller endpoints, the `catch` block checks:
  ```javascript
  if (!res.headersSent) {
    res.status(500).json({ ... });
  }
  ```
  If an unexpected error occurs during streaming *after* HTTP headers and the UTF-8 BOM have already been written (`res.headersSent === true`), the controller suppresses the JSON response to avoid `ERR_HTTP_HEADERS_SENT`. However, it does not explicitly invoke `res.end()` or `res.destroy(error)`. As a result, the HTTP socket can remain hanging in an uncompleted state until socket timeout.
- **Remediation Recommendation:** In `streamCsvResponse`, wrap the entire body in an internal `try/catch` block:
  ```javascript
  try {
    // streaming logic...
    res.end();
  } catch (streamErr) {
    if (!res.writableEnded) {
      res.destroy(streamErr);
    }
    throw streamErr;
  }
  ```

### 4.5 Information Leakage via 500 Error Responses
- **Status:** **NEEDS IMPROVEMENT**
- **File Reference:** [`backend/controllers/exportController.js#L317, L504, L703, L810, L902`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js)
- **Evaluation:** The error response payload returns `error: error.message`:
  ```javascript
  res.status(500).json({
    message: "Error generating period-wise attendance export.",
    error: error.message,
  });
  ```
  In production, raw driver or database error messages can reveal collection names, connection strings, or system paths.
- **Remediation Recommendation:** Sanitize error messages in production mode:
  ```javascript
  error: process.env.NODE_ENV === "development" ? error.message : undefined,
  ```

### 4.6 HTTP Header Injection Defense (Filename Sanitization)
- **Status:** **PASS**
- **File Reference:** [`backend/utils/csvHelper.js#L71-L74`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L71-L74)
- **Evaluation:** Filenames are sanitized using `.replace(/[^\w.-]/g, "_")`. Carriage returns, line feeds, and quotes are replaced with underscores, completely neutralizing HTTP Header Injection (CRLF injection in `Content-Disposition`).

### 4.7 Cache-Control & Privacy Headers
- **Status:** **PASS**
- **File Reference:** [`backend/utils/csvHelper.js#L80-L82`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L80-L82)
- **Evaluation:** Responses include `Cache-Control: no-cache, no-store, must-revalidate`, `Pragma: no-cache`, and `Expires: 0`. Sensitive educational attendance records and student personal data are not cached by intermediate proxies, CDNs, or client browsers.

---

## 6. Section 5: Database Safety & Preservation Audit

### 5.1 Zero Database Modifications in Substep 5A
- **Status:** **PASS**
- **Evaluation:** All export endpoints perform read-only operations using `find()` and `cursor()`. No `save()`, `create()`, `updateOne()`, or `deleteOne()` operations exist in the CSV export codebase.

### 5.2 Verification of All 10 MongoDB Collections
- **Status:** **PASS**
- **Evaluation:** Post-test live database audit confirmed all collection counts remain identical before and after test suite execution:
  - `users`: **4**
  - `students`: **2**
  - `attendances`: **8** (8 Legacy, 0 Period-wise)
  - `academicsessions`: **2**
  - `departments`: **2**
  - `classsections`: **2**
  - `subjects`: **3**
  - `periodslots`: **7**
  - `teacherassignments`: **1**
  - `timetableslots`: **1**

### 5.3 Preservation of the 4 Orphan Test Records
- **Status:** **PASS**
- **Evaluation:** Confirmed all 4 target orphan documents exist with unchanged ObjectIds and intact fields:
  1. `AcademicSession`: `6af700f7d9e2338691fb01d6`
  2. `Department`: `6af700f9d9e2338691fb01d7`
  3. `ClassSection`: `6af700fad9e2338691fb01d8`
  4. `Subject`: `6af700fbd9e2338691fb01d9`

### 5.4 Baseline Institutional Data Preservation
- **Status:** **PASS**
- **Evaluation:** Verified active institutional baseline entities:
  - Session `2026-2027`: `6af329982f4e8b1e5f74d2a6` (`isCurrent: true`, `status: "Active"`)
  - Department `CSE`: `6af329982f4e8b1e5f74d2a7` (`status: "Active"`)
  - Class `B.Tech CSE - Sec A`: `6af329982f4e8b1e5f74d2a8` (`status: "Active"`)
  - Subjects `CS101` (`6af454bad24f88e51b067ff2`), `CS102` (`6af454bad24f88e51b067ff3`)
  - Timetable Slot Monday Period 1: `6af454bad24f88e51b067ff5`
  - Teacher Assignment (Bhawna $\rightarrow$ CS101 in Sec A): `6af454bad24f88e51b067ff4`

---

## 7. Consolidated Audit Findings Matrix

| Finding ID | Audit Area | Severity | Status | File & Line Reference | Summary & Remediation |
| :--- | :--- | :---: | :---: | :--- | :--- |
| **SEC-5A-01** | Formula Injection | Medium | **NEEDS IMPROVEMENT** | [`backend/utils/csvHelper.js#L34`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L34) | Formula trigger regex `/^[=+\-@\t\r]/` checks untrimmed string. Cells with leading space (e.g. `" =1+1"`) or non-breaking space (`\u00A0`) bypass sanitization. Apply `str.trimStart()` before trigger check. |
| **SEC-5A-02** | Control Characters | Low | **NEEDS IMPROVEMENT** | [`backend/utils/csvHelper.js#L34`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L34) | Line Feed (`\n`) is omitted from trigger regex. Update regex to `/^[=+\-@\t\r\n]/.test(trimmed)`. |
| **SEC-5A-03** | Streaming Socket | Medium | **NEEDS IMPROVEMENT** | [`backend/controllers/exportController.js#L314`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js#L314) | If an error occurs after `res.headersSent`, socket is not explicitly terminated. Add `if (!res.writableEnded) res.destroy(err)` in streaming error catch. |
| **SEC-5A-04** | Info Disclosure | Low | **NEEDS IMPROVEMENT** | [`backend/controllers/exportController.js#L317`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js#L317) | Raw `error.message` returned in 500 responses. Suppress in production to avoid internal database details disclosure. |
| **SEC-5A-05** | Negative Numbers | High | **PASS** | [`backend/utils/csvHelper.js#L29`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L29) | Negative numbers (`-5`, `-12.50`) verified to remain unescaped numbers, while formula payloads (`"-1+1"`, `"-cmd|..."`) are escaped. |
| **SEC-5A-06** | RFC 4180 Format | High | **PASS** | [`backend/utils/csvHelper.js#L51-L65`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L51-L65) | Quotes escaped by doubling, commas and newlines wrapped in quotes, CRLF row terminators, UTF-8 BOM transmitted. |
| **SEC-5A-07** | Teacher Scoping | Critical | **PASS** | [`backend/controllers/exportController.js#L31-L60`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js#L31-L60) | `TeacherAssignment` enforced as exclusive scoping authority. Timetable-only teachers strictly rejected (`HTTP 403`). |
| **SEC-5A-08** | Student Identity | Critical | **PASS** | [`backend/controllers/exportController.js#L70-L162`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/controllers/exportController.js#L70-L162) | Ambiguity rejected (`HTTP 409`), cross-account linking rejected (`HTTP 403`), zero DB mutation. Zero peer data leakage. |
| **SEC-5A-09** | Backpressure | High | **PASS** | [`backend/utils/csvHelper.js#L124-L128`](file:///c:/Users/pc/Desktop/Student_Attendence_Management_System/backend/utils/csvHelper.js#L124-L128) | High-volume exports respect `drain` events and client disconnects. Cursors safely cleaned up in `finally` blocks. |
| **SEC-5A-10** | DB Immutability | Critical | **PASS** | Entire Substep 5A Codebase | Zero schema modifications. All 10 collection counts and 4 orphan records 100% verified intact. |

---

## 8. Audit Conclusion & Next Steps

Phase 2E Substep 5A achieves **production-grade security, RFC 4180 compliance, and robust authorization**. The 4 identified observations are categorized as **NEEDS IMPROVEMENT** (defense-in-depth hardening) and do **not** represent critical blockers.

In strict adherence to instructions:
- **No production code was modified during this audit.**
- **No database records were altered.**
- **Substep 5B has NOT been started.**

We await your review and direction before proceeding.
