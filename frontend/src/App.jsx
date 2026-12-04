import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Database,
  FileCheck2,
  Globe2,
  Layers,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trees,
  Waves,
  XCircle,
} from "lucide-react";
import { API_BASE_URL, fetchBackendHealth } from "./api/client";

const MODULES = [
  {
    id: "auth",
    name: "1. Authentication & RBAC",
    status: "Next Stage",
    icon: Lock,
    summary:
      "Secure registration, password hashing, JWT login, and role-based permissions for Admin, Project Owner, Field Surveyor, Verifier, Regulator, and Credit Buyer.",
  },
  {
    id: "projects",
    name: "2. Blue Carbon Projects",
    status: "Planned",
    icon: Trees,
    summary:
      "Register Mangrove, Seagrass, and Salt Marsh conservation sites with geospatial location, area (hectares), owner, and lifecycle status.",
  },
  {
    id: "mrv",
    name: "3. MRV Monitoring",
    status: "Planned",
    icon: FileCheck2,
    summary:
      "Submit carbon measurement records, environmental metrics, and off-chain evidence files with automatic SHA-256 digital integrity hashes.",
  },
  {
    id: "verification",
    name: "4. Verification Workflow",
    status: "Planned",
    icon: ClipboardCheck,
    summary:
      "Independent Verifier review queue to approve or reject MRV submissions with timestamped remarks and complete verification history.",
  },
  {
    id: "blockchain",
    name: "5. Blockchain Registry",
    status: "Planned",
    icon: Layers,
    summary:
      "Solidity smart contract on Hardhat local network storing project references, MRV evidence hashes, and key status transitions without exposing private user data.",
  },
  {
    id: "credits",
    name: "6. Carbon Credits",
    status: "Planned",
    icon: Award,
    summary:
      "Verified-only credit issuance, transfer tracking, and retirement workflow designed to prevent duplicate issuance and double counting.",
  },
  {
    id: "dashboard",
    name: "7. Analytics Dashboard",
    status: "Planned",
    icon: Activity,
    summary:
      "Live ecosystem totals, pending verification queues, verified records, credit balances, charts, and audit activity feed.",
  },
];

function App() {
  const [healthState, setHealthState] = useState({
    status: "checking",
    data: null,
    latencyMs: null,
    error: "",
    checkedAt: null,
  });
  const [selectedModuleId, setSelectedModuleId] = useState("auth");

  const runHealthCheck = useCallback(async () => {
    setHealthState((prev) => ({ ...prev, status: "checking", error: "" }));
    try {
      const { data, latencyMs } = await fetchBackendHealth();
      setHealthState({
        status: "online",
        data,
        latencyMs,
        error: "",
        checkedAt: new Date().toLocaleTimeString(),
      });
    } catch (err) {
      setHealthState({
        status: "offline",
        data: null,
        latencyMs: null,
        error: err instanceof Error ? err.message : "Unable to reach backend API",
        checkedAt: new Date().toLocaleTimeString(),
      });
    }
  }, []);

  useEffect(() => {
    runHealthCheck();
  }, [runHealthCheck]);

  const selectedModule =
    MODULES.find((item) => item.id === selectedModuleId) || MODULES[0];

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-icon" aria-hidden="true">
              <Waves size={22} />
            </div>
            <div>
              <h1 className="brand-title">Blue Carbon Registry &amp; MRV System</h1>
              <p className="brand-subtitle">
                Coastal Ecosystem Monitoring, Verification &amp; Tamper-Evident Registry
              </p>
            </div>
          </div>

          <div className="stage-pill">
            <ShieldCheck size={16} />
            <span>Stage 1: Foundation Verified</span>
          </div>
        </div>
      </header>

      <main className="main-container">
        <section className="hero-card">
          <div>
            <span className="hero-eyebrow">
              <Globe2 size={14} />
              Full-Stack Environmental Technology Prototype
            </span>
            <h2 className="hero-heading">
              Transparent Monitoring &amp; Verification for Coastal Blue Carbon
            </h2>
            <p className="hero-text">
              This platform connects a React + Vite environmental dashboard with a
              Python FastAPI backend, SQLite/SQLAlchemy database, and Solidity + Hardhat
              blockchain registry. Large field evidence files stay off-chain while
              cryptographic hashes anchor record integrity.
            </p>

            <div className="ecosystem-row">
              <span className="ecosystem-chip">
                <Trees size={15} /> Mangrove
              </span>
              <span className="ecosystem-chip">
                <Waves size={15} /> Seagrass
              </span>
              <span className="ecosystem-chip">
                <Globe2 size={15} /> Salt Marsh
              </span>
            </div>
          </div>

          <aside className="health-panel" aria-live="polite">
            <div className="health-header">
              <h3 className="health-title">Live Backend &amp; DB Diagnostics</h3>
              <button
                type="button"
                className="btn-refresh"
                onClick={runHealthCheck}
                disabled={healthState.status === "checking"}
              >
                <RefreshCw size={14} />
                {healthState.status === "checking" ? "Checking..." : "Re-check"}
              </button>
            </div>

            {healthState.status === "online" && (
              <div className="status-badge online">
                <CheckCircle2 size={16} />
                <span>FastAPI + SQLite Connected</span>
              </div>
            )}

            {healthState.status === "offline" && (
              <div className="status-badge offline">
                <XCircle size={16} />
                <span>Backend Unreachable ({healthState.error})</span>
              </div>
            )}

            {healthState.status === "checking" && (
              <div className="status-badge checking">
                <Database size={16} />
                <span>Contacting {API_BASE_URL}/api/health...</span>
              </div>
            )}

            <div className="health-meta">
              <div className="health-row">
                <span>API Endpoint</span>
                <span className="mono">{API_BASE_URL}</span>
              </div>
              <div className="health-row">
                <span>Database Status</span>
                <span className="mono">
                  {healthState.data?.database ?? "not connected"}
                </span>
              </div>
              <div className="health-row">
                <span>Response Latency</span>
                <span className="mono">
                  {healthState.latencyMs !== null ? `${healthState.latencyMs} ms` : "—"}
                </span>
              </div>
              <div className="health-row">
                <span>Last Checked</span>
                <span className="mono">{healthState.checkedAt ?? "—"}</span>
              </div>
            </div>
          </aside>
        </section>

        <section className="section-card">
          <div className="section-header">
            <div>
              <h3 className="section-title">System Architecture &amp; Build Roadmap</h3>
              <p className="section-subtitle">
                Click any module below to inspect what will be implemented in upcoming stages.
              </p>
            </div>
          </div>

          <div className="module-grid">
            {MODULES.map((mod) => {
              const Icon = mod.icon;
              const isSelected = mod.id === selectedModule.id;
              return (
                <button
                  key={mod.id}
                  type="button"
                  className={`module-item ${isSelected ? "selected" : ""}`}
                  onClick={() => setSelectedModuleId(mod.id)}
                >
                  <div className="module-top">
                    <span className="module-icon">
                      <Icon size={18} />
                    </span>
                    <span className="module-state">{mod.status}</span>
                  </div>
                  <h4 className="module-name">{mod.name}</h4>
                  <p className="module-desc">{mod.summary}</p>
                </button>
              );
            })}
          </div>

          <div className="detail-banner">
            <strong>Selected Module — {selectedModule.name}:</strong> {selectedModule.summary}
          </div>
        </section>
      </main>

      <footer className="notice-bar">
        Academic Engineering Prototype • No real carbon credits or environmental certifications are issued here.
      </footer>
    </div>
  );
}

export default App;
