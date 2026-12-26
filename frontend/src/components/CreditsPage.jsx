import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRightLeft,
  Award,
  Ban,
  CheckCircle2,
  Eye,
  PlusCircle,
  RefreshCw,
  X,
} from "lucide-react";
import {
  fetchCreditHolders,
  fetchCredits,
  fetchCreditTransactions,
  fetchEligibleMRVForCredits,
  issueCarbonCredit,
  retireCarbonCredit,
  transferCarbonCredit,
} from "../api/client";

function CreditsPage({ user }) {
  const canIssue = user.role === "admin" || user.role === "project_owner";

  const [credits, setCredits] = useState([]);
  const [eligibleMrv, setEligibleMrv] = useState([]);
  const [holders, setHolders] = useState([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [selectedMrvId, setSelectedMrvId] = useState("");
  const [issueNotes, setIssueNotes] = useState("");
  const [issuing, setIssuing] = useState(false);

  const [transferTarget, setTransferTarget] = useState(null);
  const [transferToUserId, setTransferToUserId] = useState("");
  const [transferNotes, setTransferNotes] = useState("");
  const [transferring, setTransferring] = useState(false);

  const [retireTarget, setRetireTarget] = useState(null);
  const [retireReason, setRetireReason] = useState("");
  const [retiring, setRetiring] = useState(false);

  const [historyCredit, setHistoryCredit] = useState(null);
  const [creditHistory, setCreditHistory] = useState([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [creditList, mrvList, holderList] = await Promise.all([
        fetchCredits({ status: statusFilter }),
        fetchEligibleMRVForCredits(),
        fetchCreditHolders(),
      ]);
      setCredits(creditList);
      setEligibleMrv(mrvList);
      setHolders(holderList);
      setSelectedMrvId((prev) =>
        prev && mrvList.some((m) => String(m.id) === prev)
          ? prev
          : mrvList[0]
          ? String(mrvList[0].id)
          : ""
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load carbon credits."
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const metrics = useMemo(() => {
    const active = credits.filter((c) => c.status === "Issued");
    const retired = credits.filter((c) => c.status === "Retired");
    const totalIssued = credits.reduce(
      (sum, c) => sum + (Number(c.quantity_tco2e) || 0),
      0
    );
    const totalRetired = retired.reduce(
      (sum, c) => sum + (Number(c.quantity_tco2e) || 0),
      0
    );
    return {
      batches: credits.length,
      activeCount: active.length,
      totalIssued: totalIssued.toFixed(2),
      totalRetired: totalRetired.toFixed(2),
    };
  }, [credits]);

  function canManageCredit(credit) {
    return (
      credit.status === "Issued" &&
      (user.role === "admin" || credit.owner_id === user.id)
    );
  }

  async function handleIssue(event) {
    event.preventDefault();
    if (!selectedMrvId) return;
    setError("");
    setSuccess("");
    setIssuing(true);
    try {
      const created = await issueCarbonCredit({
        mrv_record_id: Number(selectedMrvId),
        notes: issueNotes.trim() || null,
      });
      setSuccess(
        `Issued ${created.quantity_tco2e} tCO2e (${created.serial_number}) on-chain (tx ${created.blockchain_tx_hash}).`
      );
      setIssueNotes("");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Credit issuance failed.");
    } finally {
      setIssuing(false);
    }
  }

  function openTransferModal(credit) {
    setTransferTarget(credit);
    const firstRecipient = holders.find((h) => h.id !== credit.owner_id);
    setTransferToUserId(firstRecipient ? String(firstRecipient.id) : "");
    setTransferNotes("");
    setError("");
  }

  async function handleTransferSubmit(event) {
    event.preventDefault();
    if (!transferTarget || !transferToUserId) return;
    setTransferring(true);
    setError("");
    setSuccess("");
    try {
      const updated = await transferCarbonCredit(transferTarget.id, {
        to_user_id: Number(transferToUserId),
        notes: transferNotes.trim() || null,
      });
      setSuccess(
        `Transferred ${updated.serial_number} to ${updated.owner_name} (tx ${updated.blockchain_tx_hash}).`
      );
      setTransferTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Credit transfer failed.");
    } finally {
      setTransferring(false);
    }
  }

  async function handleRetireSubmit(event) {
    event.preventDefault();
    if (!retireTarget) return;
    if (retireReason.trim().length < 5) {
      setError("Retirement reason must be at least 5 characters.");
      return;
    }
    setRetiring(true);
    setError("");
    setSuccess("");
    try {
      const updated = await retireCarbonCredit(retireTarget.id, {
        reason: retireReason.trim(),
      });
      setSuccess(
        `Permanently retired ${updated.serial_number} (${updated.quantity_tco2e} tCO2e) on-chain (tx ${updated.blockchain_tx_hash}).`
      );
      setRetireTarget(null);
      setRetireReason("");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Credit retirement failed.");
    } finally {
      setRetiring(false);
    }
  }

  async function handleViewHistory(credit) {
    setError("");
    try {
      const txs = await fetchCreditTransactions(credit.id);
      setHistoryCredit(credit);
      setCreditHistory(txs);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load credit history."
      );
    }
  }

  return (
    <div className="content-stack">
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Credit Batches</div>
          <div className="kpi-value">{metrics.batches}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Active Issued Batches</div>
          <div className="kpi-value">{metrics.activeCount}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Total Issued tCO2e</div>
          <div className="kpi-value">{metrics.totalIssued} t</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Total Retired tCO2e</div>
          <div className="kpi-value">{metrics.totalRetired} t</div>
        </div>
      </div>

      {success && (
        <div className="alert-success" role="status">
          <CheckCircle2 size={16} />
          <span>{success}</span>
        </div>
      )}

      {error && (
        <div className="alert-error" role="alert">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {canIssue && (
        <section className="section-card">
          <div className="section-header">
            <div>
              <h2 className="section-title">Issue Verified Carbon Credits</h2>
              <p className="section-subtitle">
                Credits can only be minted from <strong>Verified</strong> MRV records, and each MRV record can issue credits only once (enforced in SQLite &amp; Solidity).
              </p>
            </div>
          </div>

          {eligibleMrv.length === 0 ? (
            <div className="alert-info">
              <Award size={16} />
              <span>
                No unissued Verified MRV records available. Approve an MRV record in{" "}
                <strong>Verification</strong> first.
              </span>
            </div>
          ) : (
            <form className="project-form" onSubmit={handleIssue}>
              <div className="field-row">
                <div className="field-group">
                  <label htmlFor="issue-mrv">Eligible Verified MRV Record *</label>
                  <select
                    id="issue-mrv"
                    value={selectedMrvId}
                    onChange={(e) => setSelectedMrvId(e.target.value)}
                  >
                    {eligibleMrv.map((m) => (
                      <option key={m.id} value={String(m.id)}>
                        MRV #{m.id} — {m.project_code} ({m.estimated_co2e_tonnes} tCO2e)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="issue-notes">Issuance Notes (Optional)</label>
                  <input
                    id="issue-notes"
                    type="text"
                    placeholder="e.g. 2026 verified blue carbon batch"
                    value={issueNotes}
                    onChange={(e) => setIssueNotes(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-footer">
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={issuing || !selectedMrvId}
                >
                  <PlusCircle size={15} style={{ verticalAlign: "middle", marginRight: 6 }} />
                  {issuing ? "Minting On-Chain..." : "Issue Carbon Credits On-Chain"}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Credits Ledger Table */}
      <section className="section-card">
        <div className="section-header">
          <div>
            <h2 className="section-title">Carbon Credit Registry</h2>
            <p className="section-subtitle">
              Track credit ownership, on-chain transaction hashes, transfers, and permanent retirements.
            </p>
          </div>
          <div className="header-actions">
            <select
              aria-label="Filter credits by status"
              className="inline-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="Issued">Issued</option>
              <option value="Retired">Retired</option>
            </select>
            <button
              type="button"
              className="btn-refresh"
              onClick={loadData}
              disabled={loading}
            >
              <RefreshCw size={14} />
              {loading ? "Loading..." : "Refresh"}
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Serial Number</th>
                <th>Project &amp; MRV</th>
                <th>Quantity</th>
                <th>Current Holder</th>
                <th>Status</th>
                <th>On-Chain Tx</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {credits.map((c) => {
                const manageable = canManageCredit(c);
                return (
                  <tr key={c.id}>
                    <td className="mono">{c.serial_number}</td>
                    <td>
                      <div className="cell-title">{c.project_name}</div>
                      <div className="cell-sub mono">
                        {c.project_code} • MRV #{c.mrv_record_id}
                      </div>
                    </td>
                    <td className="mono">
                      <strong>{Number(c.quantity_tco2e).toFixed(2)} tCO2e</strong>
                    </td>
                    <td>
                      <div>{c.owner_name}</div>
                      {c.owner_organization && (
                        <div className="cell-sub">{c.owner_organization}</div>
                      )}
                    </td>
                    <td>
                      <span
                        className={
                          c.status === "Issued" ? "pill-ok" : "role-pill-sm"
                        }
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="mono">
                      {c.blockchain_tx_hash
                        ? `${c.blockchain_tx_hash.slice(0, 16)}...`
                        : "—"}
                    </td>
                    <td>
                      <div className="action-group">
                        <button
                          type="button"
                          className="btn-icon"
                          title="View credit lifecycle history"
                          onClick={() => handleViewHistory(c)}
                        >
                          <Eye size={15} />
                        </button>
                        {manageable && (
                          <>
                            <button
                              type="button"
                              className="btn-small"
                              onClick={() => openTransferModal(c)}
                            >
                              <ArrowRightLeft size={13} /> Transfer
                            </button>
                            <button
                              type="button"
                              className="btn-small"
                              onClick={() => {
                                setRetireTarget(c);
                                setRetireReason("");
                              }}
                            >
                              <Ban size={13} /> Retire
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!loading && credits.length === 0 && (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    No carbon credit batches issued yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Transfer Modal */}
      {transferTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card modal-sm">
            <div className="modal-header">
              <div>
                <span className="mono modal-code">{transferTarget.serial_number}</span>
                <h3 className="modal-title">Transfer Carbon Credits</h3>
              </div>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setTransferTarget(null)}
              >
                <X size={18} />
              </button>
            </div>
            <form className="modal-body" onSubmit={handleTransferSubmit}>
              <div className="field-group">
                <label htmlFor="transfer-recipient">Recipient Account *</label>
                <select
                  id="transfer-recipient"
                  value={transferToUserId}
                  onChange={(e) => setTransferToUserId(e.target.value)}
                  required
                >
                  {holders
                    .filter((h) => h.id !== transferTarget.owner_id)
                    .map((h) => (
                      <option key={h.id} value={String(h.id)}>
                        {h.full_name} ({h.role.replace("_", " ")})
                      </option>
                    ))}
                </select>
              </div>
              <div className="field-group">
                <label htmlFor="transfer-notes">Transfer Notes (Optional)</label>
                <input
                  id="transfer-notes"
                  type="text"
                  placeholder="e.g. Allocation to corporate buyer"
                  value={transferNotes}
                  onChange={(e) => setTransferNotes(e.target.value)}
                />
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-small"
                  onClick={() => setTransferTarget(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={transferring || !transferToUserId}
                >
                  {transferring ? "Transferring..." : "Confirm Transfer"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Retire Modal */}
      {retireTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card modal-sm">
            <div className="modal-header">
              <div>
                <span className="mono modal-code">{retireTarget.serial_number}</span>
                <h3 className="modal-title">Retire Carbon Credits</h3>
              </div>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setRetireTarget(null)}
              >
                <X size={18} />
              </button>
            </div>
            <form className="modal-body" onSubmit={handleRetireSubmit}>
              <p className="detail-description">
                Retiring <strong>{retireTarget.quantity_tco2e} tCO2e</strong> is
                permanent on-chain and in SQLite—retired credits can never be
                transferred or retired again.
              </p>
              <div className="field-group">
                <label htmlFor="retire-reason">Retirement Reason *</label>
                <textarea
                  id="retire-reason"
                  rows={3}
                  placeholder="e.g. Claimed against FY 2026 maritime emissions"
                  value={retireReason}
                  onChange={(e) => setRetireReason(e.target.value)}
                  required
                />
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-small"
                  onClick={() => setRetireTarget(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-danger"
                  disabled={retiring}
                >
                  {retiring ? "Retiring..." : "Permanently Retire"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Credit Lifecycle History Modal */}
      {historyCredit && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="modal-header">
              <div>
                <span className="mono modal-code">{historyCredit.serial_number}</span>
                <h3 className="modal-title">Credit Transfer &amp; Retirement History</h3>
              </div>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setHistoryCredit(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Action</th>
                      <th>From</th>
                      <th>To</th>
                      <th>Notes</th>
                      <th>Tx Hash</th>
                    </tr>
                  </thead>
                  <tbody>
                    {creditHistory.map((tx) => (
                      <tr key={tx.id}>
                        <td>
                          <span className="role-pill-sm">{tx.action}</span>
                        </td>
                        <td>{tx.from_user_name || "Registry Mint"}</td>
                        <td>{tx.to_user_name || "Retired"}</td>
                        <td>{tx.notes || "—"}</td>
                        <td className="mono">
                          {tx.blockchain_tx_hash
                            ? `${tx.blockchain_tx_hash.slice(0, 14)}...`
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default CreditsPage;
