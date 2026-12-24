import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileCheck2,
  FileUp,
  Hash,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  deleteMRVRecord,
  downloadMRVEvidence,
  fetchMRVRecordById,
  fetchMRVRecords,
  fetchProjects,
  submitMRVRecord,
  updateMRVRecord,
  verifyMRVFileIntegrity,
} from "../api/client";

const MRV_STATUSES = ["Pending Verification", "Verified", "Rejected"];

function getTodayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

async function computeFileSha256Hex(file) {
  if (!window.crypto?.subtle) return "";
  const buffer = await file.arrayBuffer();
  const digest = await window.crypto.subtle.digest("SHA-256", buffer);
  const bytes = Array.from(new Uint8Array(digest));
  return "0x" + bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
}

function formatBytes(bytes) {
  if (bytes === null || bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function makeInitialForm(defaultProjectId = "") {
  return {
    project_id: defaultProjectId ? String(defaultProjectId) : "",
    measurement_date: getTodayIsoDate(),
    biomass_tonnes: "",
    soil_carbon_tonnes: "",
    estimated_co2e_tonnes: "",
    water_salinity_ppt: "",
    notes: "",
  };
}

function MRVPage({ user }) {
  const canSubmit = ["field_surveyor", "project_owner", "admin"].includes(user.role);

  const [projects, setProjects] = useState([]);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");

  const [projectFilter, setProjectFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");

  const [showForm, setShowForm] = useState(canSubmit);
  const [editingRecordId, setEditingRecordId] = useState(null);
  const [form, setForm] = useState(() => makeInitialForm());
  const [evidenceFile, setEvidenceFile] = useState(null);
  const [clientFileHash, setClientFileHash] = useState("");
  const [fileInputKey, setFileInputKey] = useState(0);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const [selectedRecord, setSelectedRecord] = useState(null);
  const [integrityResult, setIntegrityResult] = useState(null);
  const [integrityLoading, setIntegrityLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadProjectsList = useCallback(async () => {
    try {
      const list = await fetchProjects();
      setProjects(list);
      setForm((prev) =>
        prev.project_id || list.length === 0
          ? prev
          : { ...prev, project_id: String(list[0].id) }
      );
    } catch {
      setProjects([]);
    }
  }, []);

  const loadMRVRecords = useCallback(async () => {
    setLoading(true);
    setListError("");
    try {
      const list = await fetchMRVRecords({
        project_id: projectFilter,
        status: statusFilter,
        search: searchInput,
      });
      setRecords(list);
    } catch (err) {
      setListError(
        err instanceof Error ? err.message : "Failed to load MRV monitoring history."
      );
    } finally {
      setLoading(false);
    }
  }, [projectFilter, statusFilter, searchInput]);

  useEffect(() => {
    loadProjectsList();
  }, [loadProjectsList]);

  useEffect(() => {
    loadMRVRecords();
  }, [loadMRVRecords]);

  const metrics = useMemo(() => {
    const totalCo2e = records.reduce(
      (sum, rec) => sum + (Number(rec.estimated_co2e_tonnes) || 0),
      0
    );
    return {
      total: records.length,
      pending: records.filter((r) => r.record_status === "Pending Verification").length,
      verified: records.filter((r) => r.record_status === "Verified").length,
      totalCo2e: totalCo2e.toFixed(2),
    };
  }, [records]);

  function canModifyRecord(record) {
    return (
      record.record_status === "Pending Verification" &&
      (user.role === "admin" || record.submitted_by === user.id)
    );
  }

  function resetForm() {
    setEditingRecordId(null);
    setForm(makeInitialForm(projects[0]?.id ?? ""));
    setEvidenceFile(null);
    setClientFileHash("");
    setFileInputKey((prev) => prev + 1);
    setFormError("");
  }

  async function handleFileChange(event) {
    const file = event.target.files?.[0] || null;
    setEvidenceFile(file);
    setClientFileHash("");
    if (file) {
      try {
        const hash = await computeFileSha256Hex(file);
        setClientFileHash(hash);
      } catch {
        setClientFileHash("");
      }
    }
  }

  function startEditRecord(record) {
    setEditingRecordId(record.id);
    setForm({
      project_id: String(record.project_id),
      measurement_date: record.measurement_date,
      biomass_tonnes: String(record.biomass_tonnes),
      soil_carbon_tonnes: String(record.soil_carbon_tonnes),
      estimated_co2e_tonnes: String(record.estimated_co2e_tonnes),
      water_salinity_ppt:
        record.water_salinity_ppt !== null && record.water_salinity_ppt !== undefined
          ? String(record.water_salinity_ppt)
          : "",
      notes: record.notes || "",
    });
    setEvidenceFile(null);
    setClientFileHash("");
    setFormError("");
    setSuccessMessage("");
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError("");
    setSuccessMessage("");

    const biomass = Number(form.biomass_tonnes);
    const soilCarbon = Number(form.soil_carbon_tonnes);
    const estCo2e = Number(form.estimated_co2e_tonnes);
    const salinity =
      form.water_salinity_ppt === "" ? null : Number(form.water_salinity_ppt);

    if (editingRecordId === null && !form.project_id) {
      setFormError("Please select a registered Blue Carbon project first.");
      return;
    }
    if (!form.measurement_date) {
      setFormError("Measurement Date is required.");
      return;
    }
    if (!Number.isFinite(biomass) || biomass < 0) {
      setFormError("Biomass (tonnes) must be 0 or greater.");
      return;
    }
    if (!Number.isFinite(soilCarbon) || soilCarbon < 0) {
      setFormError("Soil Carbon (tonnes) must be 0 or greater.");
      return;
    }
    if (!Number.isFinite(estCo2e) || estCo2e <= 0) {
      setFormError("Estimated CO2e (tonnes) must be greater than 0.");
      return;
    }
    if (salinity !== null && (!Number.isFinite(salinity) || salinity < 0 || salinity > 100)) {
      setFormError("Water Salinity must be between 0 and 100 ppt.");
      return;
    }

    setSubmitting(true);
    try {
      if (editingRecordId !== null) {
        const updated = await updateMRVRecord(editingRecordId, {
          measurement_date: form.measurement_date,
          biomass_tonnes: biomass,
          soil_carbon_tonnes: soilCarbon,
          estimated_co2e_tonnes: estCo2e,
          water_salinity_ppt: salinity,
          notes: form.notes.trim() || null,
        });
        setSuccessMessage(
          `Updated MRV record #${updated.id} for ${updated.project_code}.`
        );
        resetForm();
      } else {
        if (!evidenceFile) {
          setFormError("Please attach a supporting evidence file for SHA-256 hashing.");
          setSubmitting(false);
          return;
        }
        const fd = new FormData();
        fd.append("project_id", String(form.project_id));
        fd.append("measurement_date", form.measurement_date);
        fd.append("biomass_tonnes", String(biomass));
        fd.append("soil_carbon_tonnes", String(soilCarbon));
        fd.append("estimated_co2e_tonnes", String(estCo2e));
        if (salinity !== null) {
          fd.append("water_salinity_ppt", String(salinity));
        }
        if (form.notes.trim()) {
          fd.append("notes", form.notes.trim());
        }
        fd.append("evidence_file", evidenceFile);

        const created = await submitMRVRecord(fd);
        setSuccessMessage(
          `Submitted MRV record #${created.id} (${created.project_code}) with SHA-256 ${created.evidence_sha256}.`
        );
        resetForm();
      }
      await loadMRVRecords();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to submit MRV record."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleViewRecord(recordId) {
    setListError("");
    setIntegrityResult(null);
    try {
      const fresh = await fetchMRVRecordById(recordId);
      setSelectedRecord(fresh);
    } catch (err) {
      setListError(
        err instanceof Error ? err.message : "Failed to load MRV record details."
      );
    }
  }

  async function handleCheckIntegrity(recordId) {
    setIntegrityLoading(true);
    setIntegrityResult(null);
    try {
      const res = await verifyMRVFileIntegrity(recordId);
      setIntegrityResult(res);
    } catch (err) {
      setListError(
        err instanceof Error ? err.message : "Integrity verification failed."
      );
    } finally {
      setIntegrityLoading(false);
    }
  }

  async function handleDownload(record) {
    setListError("");
    try {
      await downloadMRVEvidence(
        record.id,
        record.evidence_filename || `mrv_${record.id}_evidence`
      );
    } catch (err) {
      setListError(
        err instanceof Error ? err.message : "Failed to download evidence file."
      );
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setListError("");
    setSuccessMessage("");
    try {
      const res = await deleteMRVRecord(deleteTarget.id);
      setSuccessMessage(res.message || "MRV record deleted.");
      if (selectedRecord?.id === deleteTarget.id) setSelectedRecord(null);
      if (editingRecordId === deleteTarget.id) resetForm();
      setDeleteTarget(null);
      await loadMRVRecords();
    } catch (err) {
      setListError(err instanceof Error ? err.message : "Failed to delete record.");
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="content-stack">
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">MRV Submissions</div>
          <div className="kpi-value">{metrics.total}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Pending Verification</div>
          <div className="kpi-value">{metrics.pending}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Verified Records</div>
          <div className="kpi-value">{metrics.verified}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Total Est. CO2e</div>
          <div className="kpi-value">{metrics.totalCo2e} t</div>
        </div>
      </div>

      {successMessage && (
        <div className="alert-success" role="status">
          <CheckCircle2 size={16} />
          <span>{successMessage}</span>
        </div>
      )}

      {canSubmit ? (
        <section className="section-card">
          <div className="section-header">
            <div>
              <h2 className="section-title">
                {editingRecordId !== null
                  ? `Edit Pending MRV Record #${editingRecordId}`
                  : "Submit Carbon Monitoring (MRV) Record"}
              </h2>
              <p className="section-subtitle">
                Evidence files stay off-chain in local storage while their SHA-256 fingerprint is stored in SQLite for tamper detection.
              </p>
            </div>
            <div className="header-actions">
              {editingRecordId !== null && (
                <button type="button" className="btn-small" onClick={resetForm}>
                  Cancel Edit
                </button>
              )}
              <button
                type="button"
                className="btn-refresh"
                onClick={() => setShowForm((prev) => !prev)}
              >
                <FileUp size={14} />
                {showForm ? "Hide Form" : "New MRV Record"}
              </button>
            </div>
          </div>

          {showForm && (
            <form className="project-form" onSubmit={handleSubmit} noValidate>
              {formError && (
                <div className="alert-error" role="alert">
                  <AlertCircle size={16} />
                  <span>{formError}</span>
                </div>
              )}

              {projects.length === 0 && (
                <div className="alert-info">
                  <AlertCircle size={16} />
                  <span>
                    No Blue Carbon projects exist yet. Register a project in{" "}
                    <strong>Blue Carbon Projects</strong> first before submitting MRV data.
                  </span>
                </div>
              )}

              <div className="field-row">
                <div className="field-group">
                  <label htmlFor="mrv-project">Blue Carbon Project *</label>
                  <select
                    id="mrv-project"
                    value={form.project_id}
                    disabled={editingRecordId !== null || projects.length === 0}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, project_id: e.target.value }))
                    }
                  >
                    {projects.length === 0 ? (
                      <option value="">No registered projects</option>
                    ) : (
                      projects.map((p) => (
                        <option key={p.id} value={String(p.id)}>
                          {p.project_code} — {p.name} ({p.ecosystem_type})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="mrv-date">Measurement Date *</label>
                  <input
                    id="mrv-date"
                    type="date"
                    value={form.measurement_date}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        measurement_date: e.target.value,
                      }))
                    }
                    required
                  />
                </div>
              </div>

              <div className="field-row-4">
                <div className="field-group">
                  <label htmlFor="mrv-biomass">Biomass (tonnes) *</label>
                  <input
                    id="mrv-biomass"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="e.g. 48.2"
                    value={form.biomass_tonnes}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, biomass_tonnes: e.target.value }))
                    }
                    required
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="mrv-soil">Soil Carbon (tonnes) *</label>
                  <input
                    id="mrv-soil"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="e.g. 112.5"
                    value={form.soil_carbon_tonnes}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        soil_carbon_tonnes: e.target.value,
                      }))
                    }
                    required
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="mrv-co2e">Estimated CO2e (tonnes) *</label>
                  <input
                    id="mrv-co2e"
                    type="number"
                    min="0.01"
                    step="0.01"
                    placeholder="e.g. 195.8"
                    value={form.estimated_co2e_tonnes}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        estimated_co2e_tonnes: e.target.value,
                      }))
                    }
                    required
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="mrv-salinity">Water Salinity (ppt)</label>
                  <input
                    id="mrv-salinity"
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    placeholder="e.g. 28.4"
                    value={form.water_salinity_ppt}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        water_salinity_ppt: e.target.value,
                      }))
                    }
                  />
                </div>
              </div>

              {editingRecordId === null && (
                <div className="field-group">
                  <label htmlFor="mrv-file">
                    Supporting Field Evidence File * (.pdf, .csv, .txt, .json, .png, .jpg, .xlsx, .docx)
                  </label>
                  <input
                    key={fileInputKey}
                    id="mrv-file"
                    type="file"
                    accept=".pdf,.csv,.txt,.json,.png,.jpg,.jpeg,.xlsx,.docx"
                    onChange={handleFileChange}
                    required
                  />
                  {clientFileHash && (
                    <div className="hash-preview">
                      <Hash size={14} />
                      <span>
                        Client SHA-256 preview:{" "}
                        <code className="mono">{clientFileHash}</code>
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="field-group">
                <label htmlFor="mrv-notes">Field Notes &amp; Methodology Remarks</label>
                <textarea
                  id="mrv-notes"
                  rows={2}
                  placeholder="Plot transect coordinates, sampling depth, sensor calibration notes..."
                  value={form.notes}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, notes: e.target.value }))
                  }
                />
              </div>

              <div className="form-footer">
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={submitting || (editingRecordId === null && projects.length === 0)}
                >
                  {submitting
                    ? "Processing & Hashing..."
                    : editingRecordId !== null
                    ? "Update Pending MRV Record"
                    : "Submit MRV Record & Generate Hash"}
                </button>
              </div>
            </form>
          )}
        </section>
      ) : (
        <div className="alert-info">
          <FileCheck2 size={16} />
          <span>
            Signed in as <strong>{user.role.replace("_", " ")}</strong> — you can inspect monitoring history, download off-chain evidence, and verify SHA-256 file integrity. Submitting new MRV records is restricted to Field Surveyors, Project Owners, and Admins.
          </span>
        </div>
      )}

      {/* MRV History Table */}
      <section className="section-card">
        <div className="section-header">
          <div>
            <h2 className="section-title">MRV Monitoring History</h2>
            <p className="section-subtitle">
              Track carbon measurements, SHA-256 evidence hashes, and verification readiness.
            </p>
          </div>
          <button
            type="button"
            className="btn-refresh"
            onClick={loadMRVRecords}
            disabled={loading}
          >
            <RefreshCw size={14} />
            {loading ? "Loading..." : "Refresh"}
          </button>
        </div>

        <div className="filter-bar">
          <div className="search-input-wrap">
            <Search size={16} className="search-icon" />
            <input
              type="search"
              aria-label="Search MRV records"
              placeholder="Search by project, surveyor, filename, or SHA-256 hash..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <select
            aria-label="Filter MRV by project"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.project_code} — {p.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter MRV by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All Statuses</option>
            {MRV_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          {(searchInput || projectFilter || statusFilter) && (
            <button
              type="button"
              className="btn-small"
              onClick={() => {
                setSearchInput("");
                setProjectFilter("");
                setStatusFilter("");
              }}
            >
              Clear
            </button>
          )}
        </div>

        {listError && (
          <div className="alert-error" role="alert">
            <AlertCircle size={16} />
            <span>{listError}</span>
          </div>
        )}

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>ID / Date</th>
                <th>Project</th>
                <th>Est. CO2e</th>
                <th>Biomass / Soil</th>
                <th>Evidence &amp; SHA-256</th>
                <th>Submitter</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {records.map((rec) => {
                const editable = canModifyRecord(rec);
                return (
                  <tr key={rec.id}>
                    <td>
                      <div className="mono">MRV #{rec.id}</div>
                      <div className="cell-sub mono">{rec.measurement_date}</div>
                    </td>
                    <td>
                      <div className="cell-title">{rec.project_name}</div>
                      <div className="cell-sub mono">
                        {rec.project_code} • {rec.ecosystem_type}
                      </div>
                    </td>
                    <td className="mono">
                      <strong>{Number(rec.estimated_co2e_tonnes).toFixed(2)} t</strong>
                    </td>
                    <td className="mono">
                      <div>B: {Number(rec.biomass_tonnes).toFixed(1)} t</div>
                      <div className="cell-sub">
                        S: {Number(rec.soil_carbon_tonnes).toFixed(1)} t
                      </div>
                    </td>
                    <td>
                      <div>{rec.evidence_filename || "—"}</div>
                      <div className="cell-sub mono">
                        {rec.evidence_sha256.slice(0, 18)}...
                      </div>
                    </td>
                    <td>{rec.submitter_name}</td>
                    <td>
                      <span
                        className={
                          rec.record_status === "Verified"
                            ? "pill-ok"
                            : rec.record_status === "Rejected"
                            ? "pill-danger"
                            : "pill-warn"
                        }
                      >
                        {rec.record_status}
                      </span>
                    </td>
                    <td>
                      <div className="action-group">
                        <button
                          type="button"
                          className="btn-icon"
                          title="Inspect MRV record & verify hash"
                          onClick={() => handleViewRecord(rec.id)}
                        >
                          <Eye size={15} />
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          title="Download off-chain evidence file"
                          onClick={() => handleDownload(rec)}
                        >
                          <Download size={15} />
                        </button>
                        {editable && (
                          <>
                            <button
                              type="button"
                              className="btn-icon"
                              title="Edit pending measurements"
                              onClick={() => startEditRecord(rec)}
                            >
                              <Edit3 size={15} />
                            </button>
                            <button
                              type="button"
                              className="btn-icon danger"
                              title="Delete pending MRV record"
                              onClick={() => setDeleteTarget(rec)}
                            >
                              <Trash2 size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {!loading && records.length === 0 && (
                <tr>
                  <td colSpan={8} className="empty-cell">
                    {searchInput || projectFilter || statusFilter
                      ? "No MRV records match your filters."
                      : "No MRV monitoring records submitted yet."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* MRV Detail + Live File Integrity Verification Modal */}
      {selectedRecord && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="modal-header">
              <div>
                <span className="mono modal-code">
                  MRV #{selectedRecord.id} • {selectedRecord.project_code}
                </span>
                <h3 className="modal-title">{selectedRecord.project_name}</h3>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label="Close MRV details"
                onClick={() => setSelectedRecord(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              <div className="detail-grid">
                <div>
                  <span className="detail-label">Measurement Date</span>
                  <strong className="mono">{selectedRecord.measurement_date}</strong>
                </div>
                <div>
                  <span className="detail-label">Status</span>
                  <strong>{selectedRecord.record_status}</strong>
                </div>
                <div>
                  <span className="detail-label">Biomass / Soil Carbon</span>
                  <strong className="mono">
                    {selectedRecord.biomass_tonnes} t / {selectedRecord.soil_carbon_tonnes} t
                  </strong>
                </div>
                <div>
                  <span className="detail-label">Estimated CO2e</span>
                  <strong className="mono">
                    {selectedRecord.estimated_co2e_tonnes} tCO2e
                  </strong>
                </div>
                <div>
                  <span className="detail-label">Water Salinity</span>
                  <strong className="mono">
                    {selectedRecord.water_salinity_ppt !== null
                      ? `${selectedRecord.water_salinity_ppt} ppt`
                      : "Not recorded"}
                  </strong>
                </div>
                <div>
                  <span className="detail-label">Off-chain Evidence File</span>
                  <strong>
                    {selectedRecord.evidence_filename} (
                    {formatBytes(selectedRecord.evidence_size_bytes)})
                  </strong>
                </div>
              </div>

              {selectedRecord.notes && (
                <p className="detail-description">
                  <strong>Field Notes:</strong> {selectedRecord.notes}
                </p>
              )}

              <div className="hash-box">
                <span className="detail-label">Evidence File SHA-256 Hash</span>
                <code className="mono">{selectedRecord.evidence_sha256}</code>
                <span className="detail-label" style={{ marginTop: "0.45rem" }}>
                  MRV Record Canonical SHA-256 Hash
                </span>
                <code className="mono">{selectedRecord.record_hash || "—"}</code>
              </div>

              {integrityResult && (
                <div
                  className={
                    integrityResult.integrity_valid ? "alert-success" : "alert-error"
                  }
                >
                  <ShieldCheck size={16} />
                  <span>
                    {integrityResult.integrity_valid
                      ? "Integrity Verified: Recomputed SHA-256 of the off-chain file matches the SQLite hash."
                      : integrityResult.file_exists
                      ? "Tamper Alert: Recomputed file hash does NOT match the stored hash!"
                      : "Missing File: Evidence file was not found on off-chain storage."}
                  </span>
                </div>
              )}

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-small"
                  onClick={() => handleDownload(selectedRecord)}
                >
                  <Download size={14} /> Download File
                </button>
                <button
                  type="button"
                  className="btn-primary-sm"
                  disabled={integrityLoading}
                  onClick={() => handleCheckIntegrity(selectedRecord.id)}
                >
                  <ShieldCheck size={14} />
                  {integrityLoading ? "Checking..." : "Verify File Integrity"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card modal-sm">
            <div className="modal-header">
              <h3 className="modal-title">Confirm MRV Record Deletion</h3>
              <button
                type="button"
                className="btn-icon"
                aria-label="Cancel delete"
                onClick={() => setDeleteTarget(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <p>
                Delete pending <strong>MRV #{deleteTarget.id}</strong> for{" "}
                <span className="mono">{deleteTarget.project_code}</span> and remove its
                off-chain evidence file?
              </p>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-small"
                  onClick={() => setDeleteTarget(null)}
                  disabled={deleting}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-danger"
                  onClick={handleConfirmDelete}
                  disabled={deleting}
                >
                  {deleting ? "Deleting..." : "Delete Record"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default MRVPage;
