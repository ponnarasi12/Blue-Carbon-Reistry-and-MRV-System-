import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Database,
  Globe2,
  RefreshCw,
  ShieldCheck,
  Trees,
  Waves,
  XCircle,
} from "lucide-react";
import {
  API_BASE_URL,
  fetchBackendHealth,
  fetchBootstrapStatus,
  fetchCurrentUser,
  fetchRoles,
  getStoredToken,
  setStoredToken,
} from "./api/client";
import AuthPanel from "./components/AuthPanel";
import WorkspaceShell from "./components/WorkspaceShell";

function App() {
  const [healthState, setHealthState] = useState({
    status: "checking",
    data: null,
    latencyMs: null,
    error: "",
  });

  const [roles, setRoles] = useState([]);
  const [bootstrapStatus, setBootstrapStatus] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(true);

  const loadHealthAndMetadata = useCallback(async () => {
    setHealthState((prev) => ({ ...prev, status: "checking", error: "" }));
    try {
      const [{ data, latencyMs }, roleList, bootstrap] = await Promise.all([
        fetchBackendHealth(),
        fetchRoles(),
        fetchBootstrapStatus(),
      ]);
      setHealthState({
        status: "online",
        data,
        latencyMs,
        error: "",
      });
      setRoles(roleList);
      setBootstrapStatus(bootstrap);
    } catch (err) {
      setHealthState({
        status: "offline",
        data: null,
        latencyMs: null,
        error: err instanceof Error ? err.message : "Backend unreachable",
      });
    }
  }, []);

  const hydrateSession = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setCurrentUser(null);
      setSessionLoading(false);
      return;
    }

    try {
      const user = await fetchCurrentUser();
      setCurrentUser(user);
    } catch {
      setStoredToken(null);
      setCurrentUser(null);
    } finally {
      setSessionLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHealthAndMetadata();
    hydrateSession();
  }, [loadHealthAndMetadata, hydrateSession]);

  function handleAuthenticated(authData) {
    setStoredToken(authData.access_token);
    setCurrentUser(authData.user);
    loadHealthAndMetadata();
  }

  function handleLogout() {
    setStoredToken(null);
    setCurrentUser(null);
    loadHealthAndMetadata();
  }

  if (sessionLoading) {
    return (
      <div className="loading-screen">
        <Waves size={28} />
        <p>Verifying session with Blue Carbon Registry API...</p>
      </div>
    );
  }

  if (currentUser) {
    return (
      <WorkspaceShell
        user={currentUser}
        roles={roles}
        healthState={healthState}
        onRefreshHealth={loadHealthAndMetadata}
        onLogout={handleLogout}
      />
    );
  }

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
            <span>Stage 6: Blockchain &amp; Credits Ready</span>
          </div>
        </div>
      </header>

      <main className="main-container">
        <section className="landing-grid">
          <div className="hero-column">
            <span className="hero-eyebrow">
              <Globe2 size={14} />
              Environmental MRV &amp; Registry Platform
            </span>
            <h2 className="hero-heading">
              Verifiable Blue Carbon Accountability for Coastal Ecosystems
            </h2>
            <p className="hero-text">
              Register conservation projects across Mangrove, Seagrass, and Salt
              Marsh habitats, track field carbon measurements with SHA-256 evidence
              hashes, and manage verified credit lifecycles with strict role-based
              access control.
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

            <div className="health-panel compact">
              <div className="health-header">
                <h3 className="health-title">Live System Diagnostics</h3>
                <button
                  type="button"
                  className="btn-refresh"
                  onClick={loadHealthAndMetadata}
                  disabled={healthState.status === "checking"}
                >
                  <RefreshCw size={14} />
                  Re-check
                </button>
              </div>

              {healthState.status === "online" ? (
                <div className="status-badge online">
                  <CheckCircle2 size={16} />
                  <span>
                    FastAPI + SQLite Connected ({healthState.data?.tables?.length ?? 0} tables,{" "}
                    {healthState.latencyMs} ms)
                  </span>
                </div>
              ) : healthState.status === "offline" ? (
                <div className="status-badge offline">
                  <XCircle size={16} />
                  <span>Backend Unreachable ({healthState.error})</span>
                </div>
              ) : (
                <div className="status-badge checking">
                  <Database size={16} />
                  <span>Checking {API_BASE_URL}/api/health...</span>
                </div>
              )}
            </div>
          </div>

          <AuthPanel
            roles={roles}
            bootstrapStatus={bootstrapStatus}
            onAuthenticated={handleAuthenticated}
          />
        </section>
      </main>

      <footer className="notice-bar">
        Academic Engineering Prototype • No real carbon credits or environmental certifications are issued here.
      </footer>
    </div>
  );
}

export default App;
