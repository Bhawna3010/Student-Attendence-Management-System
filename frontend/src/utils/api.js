// Determine API Base URL from environment variable with fallback to localhost:5000
export const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:5000"
).replace(/\/+$/, "");

// Helper to generate headers including JWT Authorization token from localStorage
export const getAuthHeaders = (customHeaders = {}) => {
  const token = localStorage.getItem("token");
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...customHeaders,
  };
};

/**
 * Helper to construct a URL query string omitting undefined, null, or empty string values.
 * @param {Record<string, any>} params Key-value pairs to serialize
 * @returns {string} Sanitized query string without leading '?'
 */
export const buildQueryString = (params = {}) => {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      searchParams.append(key, String(value).trim());
    }
  }
  return searchParams.toString();
};

/**
 * Downloads a file (e.g. CSV export) from an authenticated endpoint as a binary blob.
 * Handles JWT authentication, browser download triggers, error responses,
 * and falls back to a descriptive filename when Content-Disposition is hidden by CORS.
 *
 * @param {string} url Full URL or endpoint path to fetch
 * @param {string} [fallbackFilename="export.csv"] Descriptive fallback filename
 * @returns {Promise<void>}
 */
export async function downloadFile(url, fallbackFilename = "export.csv") {
  const token = localStorage.getItem("token");
  const headers = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const response = await fetch(url, { method: "GET", headers });

  if (!response.ok) {
    let errorMessage = `Download failed with status ${response.status} (${response.statusText})`;
    try {
      const contentType = response.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        const errorData = await response.json();
        if (errorData?.message) {
          errorMessage = errorData.message;
        }
      } else {
        const textData = await response.text();
        if (textData && textData.length < 300) {
          errorMessage = textData;
        }
      }
    } catch {
      // Fall back to default status error message
    }
    throw new Error(errorMessage);
  }

  // Parse filename from Content-Disposition if accessible under CORS
  let filename = fallbackFilename;
  const disposition = response.headers.get("content-disposition");
  if (disposition && disposition.includes("filename=")) {
    const match = disposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
    if (match && match[1]) {
      const extracted = match[1].replace(/['"]/g, "").trim();
      if (extracted) {
        filename = extracted;
      }
    }
  }

  const blob = await response.blob();
  const blobUrl = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = blobUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(blobUrl);
}
