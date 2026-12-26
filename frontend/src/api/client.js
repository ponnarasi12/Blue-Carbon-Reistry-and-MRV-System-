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

async function apiRequest(path, { method = "GET", body, token, isFormData = false } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined && !isFormData) {
    headers["Content-Type"] = "application/json";
  }
  const authToken = token ?? getStoredToken();
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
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

export function fetchMRVRecords({ project_id = "", status = "", search = "" } = {}) {
  const params = new URLSearchParams();
  if (project_id) params.set("project_id", String(project_id));
  if (status) params.set("status", status);
  if (search.trim()) params.set("search", search.trim());
  const qs = params.toString();
  return apiRequest(`/api/mrv${qs ? `?${qs}` : ""}`);
}

export function fetchMRVRecordById(recordId) {
  return apiRequest(`/api/mrv/${recordId}`);
}

export function submitMRVRecord(formData) {
  return apiRequest("/api/mrv", {
    method: "POST",
    body: formData,
    isFormData: true,
  });
}

export function updateMRVRecord(recordId, payload) {
  return apiRequest(`/api/mrv/${recordId}`, {
    method: "PUT",
    body: payload,
  });
}

export function deleteMRVRecord(recordId) {
  return apiRequest(`/api/mrv/${recordId}`, {
    method: "DELETE",
  });
}

export function verifyMRVFileIntegrity(recordId) {
  return apiRequest(`/api/mrv/${recordId}/verify-file`);
}

export async function downloadMRVEvidence(recordId, fallbackFilename = "evidence.bin") {
  const authToken = getStoredToken();
  const response = await fetch(`${API_BASE_URL}/api/mrv/${recordId}/evidence`, {
    method: "GET",
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  });

  if (!response.ok) {
    let message = `Download failed (HTTP ${response.status})`;
    try {
      const err = await response.json();
      if (typeof err?.detail === "string") message = err.detail;
    } catch {
      // Ignore JSON error parsing
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = fallbackFilename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

export function fetchPendingVerificationQueue() {
  return apiRequest("/api/verifications/queue");
}

export function fetchVerifications({ decision = "", project_id = "", search = "" } = {}) {
  const params = new URLSearchParams();
  if (decision) params.set("decision", decision);
  if (project_id) params.set("project_id", String(project_id));
  if (search.trim()) params.set("search", search.trim());
  const qs = params.toString();
  return apiRequest(`/api/verifications${qs ? `?${qs}` : ""}`);
}

export function fetchVerificationById(verificationId) {
  return apiRequest(`/api/verifications/${verificationId}`);
}

export function submitVerificationDecision(payload) {
  return apiRequest("/api/verifications", {
    method: "POST",
    body: payload,
  });
}

export function fetchBlockchainStatus() {
  return apiRequest("/api/blockchain/status");
}

export function fetchBlockchainTransactions(entityType = "", limit = 50) {
  const params = new URLSearchParams();
  if (entityType) params.set("entity_type", entityType);
  params.set("limit", String(limit));
  return apiRequest(`/api/blockchain/transactions?${params.toString()}`);
}

export function anchorProjectOnChain(projectId) {
  return apiRequest(`/api/blockchain/projects/${projectId}/anchor`, {
    method: "POST",
  });
}

export function verifyProjectOnChain(projectId) {
  return apiRequest(`/api/blockchain/projects/${projectId}/verify`);
}

export function anchorVerificationOnChain(verificationId) {
  return apiRequest(`/api/blockchain/verifications/${verificationId}/anchor`, {
    method: "POST",
  });
}

export function verifyMRVOnChain(mrvId) {
  return apiRequest(`/api/blockchain/mrv/${mrvId}/verify`);
}

export function fetchCreditHolders() {
  return apiRequest("/api/credits/holders");
}

export function fetchEligibleMRVForCredits() {
  return apiRequest("/api/credits/eligible-mrv");
}

export function fetchCredits({ status = "", project_id = "" } = {}) {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (project_id) params.set("project_id", String(project_id));
  const qs = params.toString();
  return apiRequest(`/api/credits${qs ? `?${qs}` : ""}`);
}

export function fetchCreditTransactions(creditId) {
  return apiRequest(`/api/credits/${creditId}/transactions`);
}

export function issueCarbonCredit(payload) {
  return apiRequest("/api/credits/issue", {
    method: "POST",
    body: payload,
  });
}

export function transferCarbonCredit(creditId, payload) {
  return apiRequest(`/api/credits/${creditId}/transfer`, {
    method: "POST",
    body: payload,
  });
}

export function retireCarbonCredit(creditId, payload) {
  return apiRequest(`/api/credits/${creditId}/retire`, {
    method: "POST",
    body: payload,
  });
}

export { API_BASE_URL };
