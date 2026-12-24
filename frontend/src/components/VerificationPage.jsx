import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
import {
  downloadMRVEvidence,
  fetchPendingVerificationQueue,
  fetchVerificationById,
  fetchVerifications,
  submitVerificationDecision,
  verifyMRVFileIntegrity,
} from "../api/client";

function VerificationPage({ user }) {
  const canVerify = user.role === "verifier" || user.role === "admin";

  const [queue, setQueue] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const [decisionFilter, setDecisionFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");

  const [reviewTarget, setReviewTarget] = useState(null);
  const [decision, setDecision] = useState("Approved");
  const [remarks, setRemarks] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [integrityCheck, setIntegrityCheck] = useState(null);
  const [checkingFile, setCheckingFile] = useState(false);

  const [selectedVerification, setSelectedVerification] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [pendingList, historyList] = await Promise.all([
        fetchPendingVerificationQueue(),
        fetchVerifications({
          decision: decisionFilter,
          search: searchInput,
        }),
      ]);
      setQueue(pendingList);
      setHistory(historyList);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load verification data."
      );
    } finally {
      setLoading(false);
    }
  }, [decisionFilter, searchInput]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const metrics = useMemo(() => {
    const approved = history.filter((item) => item.decision === "Approved").length;
    const rejected = history.filter((item) => item.decision === "Rejected").length;
    return {
      pending: queue.length,
      totalReviews: history.length,
      approved,
      rejected,
    };
  }, [queue, history]);

  async function openReviewModal(record) {
    setReviewTarget(record);
    setDecision("Approved");
    setRemarks("");
    setReviewError("");
    setIntegrityCheck(null);
    setCheckingFile(true);
    try {
      const check = await verifyMRVFileIntegrity(record.id);
      setIntegrityCheck(check);
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : "Unable to verify evidence file hash."
      );
    } finally {
      setCheckingFile(false);
    }
  }

  async function handleDownloadEvidence(mrvId, filename) {
    setError("");
    try {
      await downloadMRVEvidence(mrvId, filename || `mrv_${mrvId}_evidence`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to download evidence file."
      );
    }
  }

  async function handleReviewSubmit(event) {
    event.preventDefault();
    if (!reviewTarget) return;
    setReviewError("");
    setSuccessMessage("");

    const trimmedRemarks = remarks.trim();
    if (trimmedRemarks.length < 5) {
      setReviewError("Verification remarks must be at least 5 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const created = await submitVerificationDecision({
        mrv_record_id: reviewTarget.id,
        decision,
        remarks: trimmedRemarks,
      });
      setSuccessMessage(
        `Verification #${created.id} recorded: MRV #${created.mrv_record_id} (${created.project_code}) marked ${created.decision}.`
      );
      setReviewTarget(null);
      await loadData();
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : "Failed to submit verification decision."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleInspectVerification(verificationId) {
    setError("");
    try {
      const detail = await fetchVerificationById(verificationId);
      setSelectedVerification(detail);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load verification details."
      );
    }
  }

  return (
    <div className="content-stack">
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Pending Queue</div>
          <div className="kpi-value">{metrics.pending}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Total Reviews</div>
          <div className="kpi-value">{metrics.totalReviews}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Approved Records</div>
          <div className="kpi-value">{metrics.approved}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Rejected Records</div>
          <div className="kpi-value">{metrics.rejected}</div>
        </div>
      </div>

      {!canVerify && (
        <div className="alert-info">
          <ClipboardCheck size={16} />
          <span>
            Signed in as <strong>{user.role.replace("_", " ")}</strong> — you have read-only access to the verification queue and history. Only <strong>Verifiers</strong> and <strong>Admins</strong> can approve or reject MRV records.
          </span>
        </div>
      )}

      {successMessage && (
        <div className="alert-success" role="status">
          <CheckCircle2 size={16} />
          <span>{successMessage}</span>
        </div>
      )}

      {error && (
        <div className="alert-error" role="alert">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Pending Verification Queue */}
      <section className="section-card">
        <div className="section-header">
          <div>
            <h2 className="section-title">Pending MRV Verification Queue</h2>
            <p className="section-subtitle">
              Inspect submitted carbon monitoring metrics, verify off-chain evidence SHA-256 hashes, and record approval or rejection remarks.
            </p>
          </div>
          <button
            type="button"
            className="btn-refresh"
            onClick={loadData}
            disabled={loading}
          >
            <RefreshCw size={14} />
            {loading ? "Loading..." : "Refresh Queue"}
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>MRV ID</th>
                <th>Project</th>
                <th>Date</th>
                <th>Est. CO2e</th>
                <th>Evidence &amp; SHA-256</th>
                <th>Submitter</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {queue.map((rec) => (
                <tr key={rec.id}>
                  <td className="mono">MRV #{rec.id}</td>
                  <td>
                    <div className="cell-title">{rec.project_name}</div>
                    <div className="cell-sub mono">
                      {rec.project_code} • {rec.ecosystem_type}
                    </div>
                  </td>
                  <td className="mono">{rec.measurement_date}</td>
                  <td className="mono">
                    <strong>{Number(rec.estimated_co2e_tonnes).toFixed(2)} t</strong>
                  </td>
                  <td>
                    <div>{rec.evidence_filename || "—"}</div>
                    <div className="cell-sub mono">
                      {rec.evidence_sha256.slice(0, 18)}...
                    </div>
                  </td>
                  <td>{rec.submitter_name}</td>
                  <td>
                    <div className="action-group">
                      <button
                        type="button"
                        className="btn-icon"
                        title="Download evidence file"
                        onClick={() =>
                          handleDownloadEvidence(rec.id, rec.evidence_filename)
                        }
                      >
                        <Download size={15} />
                      </button>
                      {canVerify && (
                        <button
                          type="button"
                          className="btn-primary-sm"
                          onClick={() => openReviewModal(rec)}
                        >
                          <ClipboardCheck size={14} />
                          Review
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && queue.length === 0 && (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    No pending MRV records awaiting verification.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Verification History */}
      <section className="section-card">
        <div className="section-header">
          <div>
            <h2 className="section-title">Verification Audit History</h2>
            <p className="section-subtitle">
              Complete log of verifier approvals, rejections, remarks, and SHA-256 verification fingerprints.
            </p>
          </div>
        </div>

        <div className="filter-bar">
          <div className="search-input-wrap">
            <Search size={16} className="search-icon" />
            <input
              type="search"
              aria-label="Search verification history"
              placeholder="Search by project, verifier, remarks, or hash..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <select
            aria-label="Filter by verification decision"
            value={decisionFilter}
            onChange={(e) => setDecisionFilter(e.target.value)}
          >
            <option value="">All Decisions</option>
            <option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option>
          </select>

          {(searchInput || decisionFilter) && (
            <button
              type="button"
              className="btn-small"
              onClick={() => {
                setSearchInput("");
                setDecisionFilter("");
              }}
            >
              Clear
            </button>
          )}
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>ID / Timestamp</th>
                <th>Project &amp; MRV</th>
                <th>Est. CO2e</th>
                <th>Decision</th>
                <th>Verifier</th>
                <th>Remarks</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {history.map((item) => (
                <tr key={item.id}>
                  <td>
                    <div className="mono">VER #{item.id}</div>
                    <div className="cell-sub mono">
                      {new Date(item.verified_at).toLocaleString()}
                    </div>
                  </td>
                  <td>
                    <div className="cell-title">{item.project_name}</div>
                    <div className="cell-sub mono">
                      {item.project_code} • MRV #{item.mrv_record_id}
                    </div>
                  </td>
                  <td className="mono">
                    {Number(item.estimated_co2e_tonnes).toFixed(2)} t
                  </td>
                  <td>
                    <span
                      className={
                        item.decision === "Approved" ? "pill-ok" : "pill-danger"
                      }
                    >
                      {item.decision}
                    </span>
                  </td>
                  <td>
                    <div>{item.verifier_name}</div>
                    {item.verifier_organization && (
                      <div className="cell-sub">{item.verifier_organization}</div>
                    )}
                  </td>
                  <td>
                    {item.remarks.length > 72
                      ? `${item.remarks.slice(0, 72)}...`
                      : item.remarks}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn-icon"
                      title="Inspect verification record"
                      onClick={() => handleInspectVerification(item.id)}
                    >
                      <Eye size={15} />
                    </button>
                  </td>
                </tr>
              ))}
              {!loading && history.length === 0 && (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    {searchInput || decisionFilter
                      ? "No verification records match your current filter."
                      : "No verification reviews recorded yet."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Review Modal */}
      {reviewTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="modal-header">
              <div>
                <span className="mono modal-code">
                  Reviewing MRV #{reviewTarget.id} • {reviewTarget.project_code}
                </span>
                <h3 className="modal-title">{reviewTarget.project_name}</h3>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label="Close review modal"
                onClick={() => setReviewTarget(null)}
              >
                <X size={18} />
              </button>
            </div>

            <form className="modal-body" onSubmit={handleReviewSubmit}>
              <div className="detail-grid">
                <div>
                  <span className="detail-label">Measurement Date</span>
                  <strong className="mono">{reviewTarget.measurement_date}</strong>
                </div>
                <div>
                  <span className="detail-label">Submitted By</span>
                  <strong>{reviewTarget.submitter_name}</strong>
                </div>
                <div>
                  <span className="detail-label">Biomass / Soil Carbon</span>
                  <strong className="mono">
                    {reviewTarget.biomass_tonnes} t / {reviewTarget.soil_carbon_tonnes} t
                  </strong>
                </div>
                <div>
                  <span className="detail-label">Estimated CO2e</span>
                  <strong className="mono">
                    {reviewTarget.estimated_co2e_tonnes} tCO2e
                  </strong>
                </div>
              </div>

              <div className="hash-box">
                <span className="detail-label">Evidence File &amp; SHA-256</span>
                <strong>{reviewTarget.evidence_filename}</strong>
                <code className="mono">{reviewTarget.evidence_sha256}</code>
              </div>

              {checkingFile ? (
                <div className="alert-info">
                  <ShieldCheck size={16} />
                  <span>Verifying off-chain evidence file SHA-256 integrity...</span>
                </div>
              ) : (
                integrityCheck && (
                  <div
                    className={
                      integrityCheck.integrity_valid ? "alert-success" : "alert-error"
                    }
                  >
                    <ShieldCheck size={16} />
                    <span>
                      {integrityCheck.integrity_valid
                        ? "Evidence Integrity Passed: Off-chain file matches SQLite SHA-256."
                        : "Integrity Warning: Off-chain file is missing or altered — Approval is blocked."}
                    </span>
                  </div>
                )
              )}

              {reviewError && (
                <div className="alert-error" role="alert">
                  <AlertCircle size={16} />
                  <span>{reviewError}</span>
                </div>
              )}

              <div className="field-group">
                <label>Verification Decision *</label>
                <div className="decision-row">
                  <button
                    type="button"
                    className={`decision-btn approve ${
                      decision === "Approved" ? "active" : ""
                    }`}
                    onClick={() => setDecision("Approved")}
                  >
                    <CheckCircle2 size={16} />
                    Approve Record
                  </button>
                  <button
                    type="button"
                    className={`decision-btn reject ${
                      decision === "Rejected" ? "active" : ""
                    }`}
                    onClick={() => setDecision("Rejected")}
                  >
                    <XCircle size={16} />
                    Reject Record
                  </button>
                </div>
              </div>

              <div className="field-group">
                <label htmlFor="ver-remarks">Verification Remarks *</label>
                <textarea
                  id="ver-remarks"
                  rows={3}
                  placeholder="Provide audit findings, methodology validation notes, or rejection reason (minimum 5 characters)..."
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  required
                />
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-small"
                  onClick={() => setReviewTarget(null)}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={decision === "Rejected" ? "btn-danger" : "btn-primary"}
                  disabled={submitting}
                >
                  {submitting
                    ? "Recording Decision..."
                    : `Confirm ${decision}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Verification Detail Modal */}
      {selectedVerification && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="modal-header">
              <div>
                <span className="mono modal-code">
                  Verification #{selectedVerification.id} •{" "}
                  {selectedVerification.project_code}
                </span>
                <h3 className="modal-title">{selectedVerification.project_name}</h3>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label="Close details"
                onClick={() => setSelectedVerification(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              <div className="detail-grid">
                <div>
                  <span className="detail-label">Decision</span>
                  <strong>{selectedVerification.decision}</strong>
                </div>
                <div>
                  <span className="detail-label">Verifier</span>
                  <strong>{selectedVerification.verifier_name}</strong>
                </div>
                <div>
                  <span className="detail-label">MRV Record</span>
                  <strong className="mono">
                    MRV #{selectedVerification.mrv_record_id} (
                    {selectedVerification.measurement_date})
                  </strong>
                </div>
                <div>
                  <span className="detail-label">Estimated CO2e</span>
                  <strong className="mono">
                    {selectedVerification.estimated_co2e_tonnes} tCO2e
                  </strong>
                </div>
              </div>

              <p className="detail-description">
                <strong>Verifier Remarks:</strong> {selectedVerification.remarks}
              </p>

              <div className="hash-box">
                <span className="detail-label">Evidence SHA-256</span>
                <code className="mono">{selectedVerification.evidence_sha256}</code>
                <span className="detail-label" style={{ marginTop: "0.45rem" }}>
                  Verification Decision Hash
                </span>
                <code className="mono">{selectedVerification.record_hash || "—"}</code>
                <span className="detail-label" style={{ marginTop: "0.45rem" }}>
                  Blockchain Anchor
                </span>
                <code className="mono">
                  {selectedVerification.blockchain_tx_hash ||
                    "Pending Stage 6 on-chain anchor"}
                </code>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default VerificationPage;
