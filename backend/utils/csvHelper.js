/**
 * CSV Helper Utility
 * Implements RFC 4180 compliant CSV serialization, UTF-8 BOM, CRLF row terminators,
 * formula injection prevention (CWE-1236) with negative number preservation, and cursor streaming.
 */

/**
 * Sanitizes a single cell value against CSV formula injection (CWE-1236).
 * Prepend single-quote (') to cells starting with =, +, -, @, \t, \r, \n, |, %
 * or cells containing leading whitespace/control-characters followed by dangerous triggers.
 *
 * CRITICAL EXCEPTIONS & INVARIANTS:
 * 1. Legitimate numbers (numbers or exact numeric strings like -5, -12.50, 0, 100) are preserved unescaped.
 * 2. Original cell content is preserved after the prepended apostrophe (no silent trimming or stripping).
 * 3. Whitespace/control-character prefixed formula strings (e.g. " =1+1", "\u00A0@SUM", "\n+cmd") are detected and escaped.
 */
function sanitizeCsvCell(value) {
  if (value === null || value === undefined) {
    return "";
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    return String(value);
  }

  if (typeof value === "boolean") {
    return String(value);
  }

  const str = String(value);
  if (str === "") {
    return "";
  }

  // Preserve genuine integer and floating-point numbers (including negative numbers)
  if (/^-?\d+(\.\d+)?$/.test(str)) {
    return str;
  }

  // Direct formula triggers at index 0: =, +, -, @, \t, \r, \n, |, %
  if (/^[=+\-@\t\r\n|%]/.test(str)) {
    return "'" + str;
  }

  // Strip leading whitespace (ASCII and Unicode including NBSP \u00A0, zero-width spaces \u200B-\u200D)
  // and control characters to detect dangerous formula prefixes hidden behind whitespace or control characters
  const stripped = str.replace(/^[\s\x00-\x1F\x7F\u00A0\u1680\u2000-\u200D\u2028\u2029\u202F\u205F\u3000\uFEFF]+/, "");

  if (stripped.length > 0 && /^[=+\-@|%]/.test(stripped)) {
    // Dangerous formula prefix detected after whitespace/control characters!
    // Prepend apostrophe while preserving the original cell content intact.
    return "'" + str;
  }

  return str;
}

/**
 * Escapes a cell according to RFC 4180 rules.
 * If the cell contains double quotes, commas, newlines, or carriage returns:
 * - Internal double quotes are escaped by doubling them ("" -> """")
 * - The entire cell is enclosed in double quotes
 */
function escapeCsvField(value) {
  const sanitized = sanitizeCsvCell(value);
  const str = typeof sanitized === "string" ? sanitized : String(sanitized);

  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Serializes an array of cells into an RFC 4180 compliant CSV line terminated by CRLF (\r\n).
 */
function serializeCsvRow(cells) {
  if (!Array.isArray(cells)) {
    return "\r\n";
  }
  return cells.map(escapeCsvField).join(",") + "\r\n";
}

/**
 * Sets standardized HTTP headers for CSV downloads.
 */
function setCsvHeaders(res, filename) {
  const safeFilename = (filename || "export.csv")
    .replace(/[^\w.-]/g, "_")
    .replace(/\.csv$/i, "") + ".csv";

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${safeFilename}"`
  );
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
}

/**
 * Streams CSV data to the HTTP response with UTF-8 BOM, RFC 4180 headers, and backpressure handling.
 * Supports either an array of rows or a Mongoose QueryCursor / AsyncIterable.
 *
 * @param {object} res Express response object
 * @param {object} options
 * @param {string} options.filename Output file name
 * @param {string[]} options.headers CSV header row
 * @param {Array} [options.rows] In-memory array of items
 * @param {AsyncIterable} [options.cursor] Mongoose query cursor for streaming
 * @param {Function} [options.transformRow] Function to transform each item/doc into a row array
 */
async function streamCsvResponse(res, { filename, headers, rows, cursor, transformRow }) {
  setCsvHeaders(res, filename);

  // Write UTF-8 Byte Order Mark (BOM) so spreadsheet apps (Excel) correctly parse UTF-8 characters
  res.write("\uFEFF");

  // Write header row
  if (Array.isArray(headers) && headers.length > 0) {
    res.write(serializeCsvRow(headers));
  }

  try {
    // Stream using cursor if provided
    if (cursor && typeof cursor[Symbol.asyncIterator] === "function") {
      let clientDisconnected = false;
      const onClose = () => {
        clientDisconnected = true;
        if (typeof cursor.close === "function") {
          cursor.close().catch(() => {});
        }
      };
      res.on("close", onClose);

      try {
        for await (const doc of cursor) {
          if (clientDisconnected) break;
          const row = transformRow ? await transformRow(doc) : doc;
          if (row && Array.isArray(row)) {
            const canContinue = res.write(serializeCsvRow(row));
            if (!canContinue) {
              await new Promise((resolve) => res.once("drain", resolve));
            }
          }
        }
      } finally {
        res.removeListener("close", onClose);
        if (typeof cursor.close === "function") {
          await cursor.close().catch(() => {});
        }
      }
    } else if (Array.isArray(rows)) {
      // Write in-memory rows
      for (const item of rows) {
        const row = transformRow ? await transformRow(item) : item;
        if (row && Array.isArray(row)) {
          const canContinue = res.write(serializeCsvRow(row));
          if (!canContinue) {
            await new Promise((resolve) => res.once("drain", resolve));
          }
        }
      }
    }

    if (!res.writableEnded) {
      res.end();
    }
  } catch (streamError) {
    // Guaranteed cursor cleanup on streaming failure
    if (cursor && typeof cursor.close === "function") {
      await cursor.close().catch(() => {});
    }
    // Safely terminate the socket so the HTTP connection never hangs
    if (!res.writableEnded) {
      res.destroy(streamError);
    }
    throw streamError;
  }
}

module.exports = {
  sanitizeCsvCell,
  escapeCsvField,
  serializeCsvRow,
  setCsvHeaders,
  streamCsvResponse,
};
