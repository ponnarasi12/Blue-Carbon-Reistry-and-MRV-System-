const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, "") || "http://127.0.0.1:8000";

const TOKEN_STORAGE_KEY = "blue_carbon_mrv_token";

export function getStoredToken() {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function apiRequest(path, { method = "GET", body, token } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const authToken = token ?? getStoredToken();
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    let message = `Request failed (HTTP ${response.status})`;
    if (typeof payload?.detail === "string") {
      message = payload.detail;
    } else if (Array.isArray(payload?.detail) && payload.detail.length > 0) {
      message = payload.detail
        .map((item) => item?.msg || JSON.stringify(item))
        .join("; ");
    }
    const err = new Error(message);
    err.status = response.status;
    throw err;
  }

  return payload;
}

/**
 * Fetch live backend and SQLite health metadata from FastAPI.
 * @returns {Promise<{data: object, latencyMs: number}>}
 */
export async function fetchBackendHealth() {
  const startedAt = performance.now();
  const data = await apiRequest("/api/health", { token: "" });
  const latencyMs = Math.round(performance.now() - startedAt);
  return { data, latencyMs };
}

export function fetchRoles() {
  return apiRequest("/api/auth/roles", { token: "" });
}

export function fetchBootstrapStatus() {
  return apiRequest("/api/auth/bootstrap-status", { token: "" });
}

export function registerAccount(payload) {
  return apiRequest("/api/auth/register", {
    method: "POST",
    body: payload,
    token: "",
  });
}

export function loginAccount(payload) {
  return apiRequest("/api/auth/login", {
    method: "POST",
    body: payload,
    token: "",
  });
}

export function fetchCurrentUser() {
  return apiRequest("/api/auth/me");
}

export function fetchUsers() {
  return apiRequest("/api/auth/users");
}

export function updateUserAdmin(userId, payload) {
  return apiRequest(`/api/auth/users/${userId}`, {
    method: "PATCH",
    body: payload,
  });
}

export function fetchAuditLogs(limit = 30) {
  return apiRequest(`/api/audit-logs?limit=${limit}`);
}

export function fetchProjectOwners() {
  return apiRequest("/api/projects/owners");
}

export function fetchProjects({ search = "", ecosystem_type = "", status = "" } = {}) {
  const params = new URLSearchParams();
  if (search.trim()) params.set("search", search.trim());
  if (ecosystem_type) params.set("ecosystem_type", ecosystem_type);
  if (status) params.set("status", status);
  const qs = params.toString();
  return apiRequest(`/api/projects${qs ? `?${qs}` : ""}`);
}

export function fetchProjectById(projectId) {
  return apiRequest(`/api/projects/${projectId}`);
}

export function createProject(payload) {
  return apiRequest("/api/projects", {
    method: "POST",
    body: payload,
  });
}

export function updateProject(projectId, payload) {
  return apiRequest(`/api/projects/${projectId}`, {
    method: "PUT",
    body: payload,
  });
}

export function deleteProject(projectId) {
  return apiRequest(`/api/projects/${projectId}`, {
    method: "DELETE",
  });
}

export { API_BASE_URL };
