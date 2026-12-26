import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Link2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  anchorProjectOnChain,
  anchorVerificationOnChain,
  fetchBlockchainStatus,
  fetchBlockchainTransactions,
  fetchProjects,
  fetchVerifications,
  verifyMRVOnChain,
  verifyProjectOnChain,
} from "../api/client";

function BlockchainPage({ user }) {
  const canAnchorProject = user.role === "admin" || user.role === "project_owner";
  const canAnchorVerification = user.role === "admin" || user.role === "verifier";

  const [chainStatus, setChainStatus] = useState(null);
  const [projects, setProjects] = useState([]);
  const [verifications, setVerifications] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busyKey, setBusyKey] = useState("");
  const [integrityResults, setIntegrityResults] = useState({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [statusData, projList, verList, txList] = await Promise.all([
        fetchBlockchainStatus(),
        fetchProjects(),
        fetchVerifications(),
        fetchBlockchainTransactions("", 50),
      ]);
      setChainStatus(statusData);
      setProjects(projList);
      setVerifications(verList);
      setTransactions(txList);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load blockchain registry data."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleAnchorProject(project) {
    setBusyKey(`proj-${project.id}`);
    setError("");
    setSuccess("");
    try {
      const tx = await anchorProjectOnChain(project.id);
      setSuccess(
        `Anchored project ${project.project_code} on-chain (tx ${tx.tx_hash}, block #${tx.block_number}).`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to anchor project.");
    } finally {
      setBusyKey("");
    }
  }

  async function handleVerifyProject(project) {
    setBusyKey(`ver-proj-${project.id}`);
    setError("");
    try {
      const res = await verifyProjectOnChain(project.id);
      setIntegrityResults((prev) => ({
        ...prev,
        [`proj-${project.id}`]: res,
      }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "On-chain verification check failed."
      );
    } finally {
      setBusyKey("");
    }
  }

  async function handleAnchorVerification(ver) {
    setBusyKey(`ver-${ver.id}`);
    setError("");
    setSuccess("");
    try {
      const tx = await anchorVerificationOnChain(ver.id);
      setSuccess(
        `Anchored Verification #${ver.id} (MRV #${ver.mrv_record_id}) on-chain (tx ${tx.tx_hash}, block #${tx.block_number}).`
      );
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to anchor verification."
      );
    } finally {
      setBusyKey("");
    }
  }

  async function handleVerifyMRV(ver) {
    setBusyKey(`ver-mrv-${ver.mrv_record_id}`);
    setError("");
    try {
      const res = await verifyMRVOnChain(ver.mrv_record_id);
      setIntegrityResults((prev) => ({
        ...prev,
        [`mrv-${ver.mrv_record_id}`]: res,
      }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "On-chain MRV verification failed."
      );
    } finally {
      setBusyKey("");
    }
  }

  return (
    <div className="content-stack">
      {/* Live Hardhat / Smart Contract Status */}
      <section className="section-card">
        <div className="section-header">
          <div>
            <h2 className="section-title">Hardhat Smart Contract Registry</h2>
            <p className="section-subtitle">
              Only cryptographic SHA-256 record hashes, anonymized holder IDs, and status milestones are written to BlueCarbonRegistry.sol. Files and personal user details remain off-chain.
            </p>
          </div>
          <button
            type="button"
            className="btn-refresh"
            onClick={loadAll}
            disabled={loading}
          >
            <RefreshCw size={14} />
            {loading ? "Refreshing..." : "Refresh Chain"}
          </button>
        </div>

        {chainStatus?.connected && chainStatus?.contract_deployed ? (
          <div className="alert-success">
            <CheckCircle2 size={16} />
            <span>
              Hardhat Node Connected (Chain ID {chainStatus.chain_id} • Block #
              {chainStatus.block_number}) • Contract{" "}
              <code className="mono">{chainStatus.contract_address}</code>
            </span>
          </div>
        ) : (
          <div className="alert-error">
            <XCircle size={16} />
            <span>
              {chainStatus?.error ||
                "Hardhat node or BlueCarbonRegistry contract is offline."}
            </span>
          </div>
        )}

        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-label">Anchored Projects</div>
            <div className="kpi-value">
              {chainStatus?.total_anchored_projects ?? 0}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Anchored Verifications</div>
            <div className="kpi-value">
              {chainStatus?.total_anchored_verifications ?? 0}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">On-Chain Credits</div>
            <div className="kpi-value">
              {chainStatus?.total_issued_credits ?? 0}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Verified Tx Receipts</div>
            <div className="kpi-value">{transactions.length}</div>
          </div>
        </div>
      </section>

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

      {/* Anchor & Verify Projects */}
      <section className="section-card">
        <div className="section-header">
          <div>
            <h2 className="section-title">Project Registration Anchors</h2>
            <p className="section-subtitle">
              Anchor project record hashes on-chain or verify that SQLite data matches the smart contract.
            </p>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Project</th>
                <th>Status</th>
                <th>SQLite Hash</th>
                <th>On-Chain Tx</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => {
                const check = integrityResults[`proj-${p.id}`];
                const canAnchorThis =
                  canAnchorProject &&
                  (user.role === "admin" || p.owner_id === user.id);
                return (
                  <tr key={p.id}>
                    <td>
                      <div className="cell-title">{p.name}</div>
                      <div className="cell-sub mono">
                        {p.project_code} • {p.ecosystem_type}
                      </div>
                    </td>
                    <td>
                      <span className="status-chip">{p.status}</span>
                    </td>
                    <td className="mono">
                      {p.record_hash ? `${p.record_hash.slice(0, 18)}...` : "—"}
                    </td>
                    <td className="mono">
                      {p.blockchain_tx_hash ? (
                        <span className="pill-ok">
                          {p.blockchain_tx_hash.slice(0, 16)}...
                        </span>
                      ) : (
                        <span className="pill-warn">Not Anchored</span>
                      )}
                      {check && (
                        <div className="cell-sub">
                          {check.matches
                            ? "On-chain match verified"
                            : check.anchored_on_chain
                            ? "Hash mismatch!"
                            : "Not anchored on-chain"}
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="action-group">
                        {canAnchorThis && (
                          <button
                            type="button"
                            className="btn-primary-sm"
                            disabled={busyKey === `proj-${p.id}`}
                            onClick={() => handleAnchorProject(p)}
                          >
                            <Link2 size={14} />
                            {p.blockchain_tx_hash ? "Sync Status" : "Anchor"}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-small"
                          disabled={busyKey === `ver-proj-${p.id}`}
                          onClick={() => handleVerifyProject(p)}
                        >
                          <ShieldCheck size={14} /> Verify
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!loading && projects.length === 0 && (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    No registered Blue Carbon projects found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Anchor & Verify MRV Verifications */}
      <section className="section-card">
        <div className="section-header">
          <div>
            <h2 className="section-title">MRV Verification &amp; Evidence Hash Anchors</h2>
            <p className="section-subtitle">
              Anchor verified MRV evidence SHA-256 digests and verifier decisions to BlueCarbonRegistry.
            </p>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Verification</th>
                <th>Project &amp; MRV</th>
                <th>Decision</th>
                <th>Evidence SHA-256</th>
                <th>On-Chain Tx</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {verifications.map((v) => {
                const check = integrityResults[`mrv-${v.mrv_record_id}`];
                return (
                  <tr key={v.id}>
                    <td className="mono">VER #{v.id}</td>
                    <td>
                      <div className="cell-title">{v.project_code}</div>
                      <div className="cell-sub mono">MRV #{v.mrv_record_id}</div>
                    </td>
                    <td>
                      <span
                        className={
                          v.decision === "Approved" ? "pill-ok" : "pill-danger"
                        }
                      >
                        {v.decision}
                      </span>
                    </td>
                    <td className="mono">{v.evidence_sha256.slice(0, 18)}...</td>
                    <td className="mono">
                      {v.blockchain_tx_hash ? (
                        <span className="pill-ok">
                          {v.blockchain_tx_hash.slice(0, 16)}...
                        </span>
                      ) : (
                        <span className="pill-warn">Not Anchored</span>
                      )}
                      {check && (
                        <div className="cell-sub">
                          {check.matches
                            ? "On-chain match verified"
                            : check.anchored_on_chain
                            ? "Hash mismatch!"
                            : "Not anchored"}
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="action-group">
                        {canAnchorVerification && !v.blockchain_tx_hash && (
                          <button
                            type="button"
                            className="btn-primary-sm"
                            disabled={busyKey === `ver-${v.id}`}
                            onClick={() => handleAnchorVerification(v)}
                          >
                            <Link2 size={14} /> Anchor
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-small"
                          disabled={busyKey === `ver-mrv-${v.mrv_record_id}`}
                          onClick={() => handleVerifyMRV(v)}
                        >
                          <ShieldCheck size={14} /> Verify
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!loading && verifications.length === 0 && (
                <tr>
                  <td colSpan={6} className="empty-cell">
                    No completed verification decisions found yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Immutable Transaction Receipt Ledger */}
      <section className="section-card">
        <div className="section-header">
          <div>
            <h2 className="section-title">On-Chain Transaction Ledger</h2>
            <p className="section-subtitle">
              Real Hardhat transaction receipts, block numbers, gas usage, and block timestamps.
            </p>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Block &amp; Timestamp</th>
                <th>Action</th>
                <th>Entity</th>
                <th>Transaction Hash</th>
                <th>Gas Used</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((tx) => (
                <tr key={tx.id}>
                  <td>
                    <div className="mono">Block #{tx.block_number}</div>
                    <div className="cell-sub mono">
                      {new Date(tx.block_timestamp).toLocaleString()}
                    </div>
                  </td>
                  <td>
                    <span className="role-pill-sm">{tx.action}</span>
                  </td>
                  <td className="mono">
                    {tx.entity_type} #{tx.entity_id}
                  </td>
                  <td className="mono" title={tx.tx_hash}>
                    <Cpu size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />
                    {tx.tx_hash}
                  </td>
                  <td className="mono">{tx.gas_used}</td>
                </tr>
              ))}
              {!loading && transactions.length === 0 && (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    No on-chain transactions recorded yet. Anchor a project, verification, or issue a credit to create a transaction.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default BlockchainPage;
