const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, "") || "http://127.0.0.1:8000";

/**
 * Fetch live backend and SQLite health metadata from FastAPI.
 * @returns {Promise<{data: object, latencyMs: number}>}
 */
export async function fetchBackendHealth() {
  const startedAt = performance.now();
  const response = await fetch(`${API_BASE_URL}/api/health`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errBody = await response.json();
      if (errBody?.detail) {
        detail = errBody.detail;
      }
    } catch {
      // Ignore JSON parsing failure on non-JSON error responses.
    }
    throw new Error(detail);
  }

  const data = await response.json();
  const latencyMs = Math.round(performance.now() - startedAt);
  return { data, latencyMs };
}

export { API_BASE_URL };
