import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Eye,
  FolderPlus,
  Globe2,
  MapPin,
  RefreshCw,
  Search,
  Trash2,
  Trees,
  Waves,
  X,
} from "lucide-react";
import {
  createProject,
  deleteProject,
  fetchProjectById,
  fetchProjectOwners,
  fetchProjects,
  updateProject,
} from "../api/client";

const ECOSYSTEM_TYPES = ["Mangrove", "Seagrass", "Salt Marsh"];
const PROJECT_STATUSES = [
  "Registered",
  "Active",
  "Under Monitoring",
  "Suspended",
  "Completed",
];

function getTodayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function makeInitialForm(user) {
  return {
    name: "",
    description: "",
    ecosystem_type: "Mangrove",
    location: "",
    area_hectares: "",
    owner_id: String(user.id),
    registration_date: getTodayIsoDate(),
    status: "Registered",
    latitude: "",
    longitude: "",
  };
}

function ProjectsPage({ user }) {
  const canCreate = user.role === "admin" || user.role === "project_owner";

  const [projects, setProjects] = useState([]);
  const [owners, setOwners] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");

  const [searchInput, setSearchInput] = useState("");
  const [ecosystemFilter, setEcosystemFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [showForm, setShowForm] = useState(canCreate);
  const [editingProjectId, setEditingProjectId] = useState(null);
  const [form, setForm] = useState(() => makeInitialForm(user));
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const [selectedProject, setSelectedProject] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setListError("");
    try {
      const data = await fetchProjects({
        search: searchInput,
        ecosystem_type: ecosystemFilter,
        status: statusFilter,
      });
      setProjects(data);
    } catch (err) {
      setListError(err instanceof Error ? err.message : "Failed to load projects.");
    } finally {
      setLoading(false);
    }
  }, [searchInput, ecosystemFilter, statusFilter]);

  const loadOwners = useCallback(async () => {
    if (!canCreate) return;
    try {
      const list = await fetchProjectOwners();
      setOwners(list);
    } catch {
      setOwners([
        {
          id: user.id,
          full_name: user.full_name,
          email: user.email,
          role: user.role,
          organization: user.organization,
        },
      ]);
    }
  }, [canCreate, user]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    loadOwners();
  }, [loadOwners]);

  const metrics = useMemo(() => {
    const totalArea = projects.reduce(
      (sum, item) => sum + (Number(item.area_hectares) || 0),
      0
    );
    return {
      total: projects.length,
      totalArea: totalArea.toFixed(2),
      mangrove: projects.filter((p) => p.ecosystem_type === "Mangrove").length,
      seagrass: projects.filter((p) => p.ecosystem_type === "Seagrass").length,
      saltMarsh: projects.filter((p) => p.ecosystem_type === "Salt Marsh").length,
    };
  }, [projects]);

  function canModifyProject(project) {
    return user.role === "admin" || project.owner_id === user.id;
  }

  function resetForm() {
    setEditingProjectId(null);
    setForm(makeInitialForm(user));
    setFormError("");
  }

  function startNewProject() {
    resetForm();
    setShowForm(true);
    setSuccessMessage("");
  }

  function startEditProject(project) {
    setEditingProjectId(project.id);
    setForm({
      name: project.name,
      description: project.description || "",
      ecosystem_type: project.ecosystem_type,
      location: project.location,
      area_hectares: String(project.area_hectares),
      owner_id: String(project.owner_id),
      registration_date: project.registration_date,
      status: project.status,
      latitude: project.latitude ?? "",
      longitude: project.longitude ?? "",
    });
    setFormError("");
    setSuccessMessage("");
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleViewProject(projectId) {
    setDetailLoading(true);
    setListError("");
    try {
      const fresh = await fetchProjectById(projectId);
      setSelectedProject(fresh);
    } catch (err) {
      setListError(
        err instanceof Error ? err.message : "Failed to load project details."
      );
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    setFormError("");
    setSuccessMessage("");

    const trimmedName = form.name.trim();
    const trimmedDesc = form.description.trim();
    const trimmedLocation = form.location.trim();
    const areaNum = Number(form.area_hectares);

    if (trimmedName.length < 3) {
      setFormError("Project Name must be at least 3 characters.");
      return;
    }
    if (trimmedDesc.length < 10) {
      setFormError("Project Description must be at least 10 characters.");
      return;
    }
    if (trimmedLocation.length < 2) {
      setFormError("Project Location is required.");
      return;
    }
    if (!Number.isFinite(areaNum) || areaNum <= 0) {
      setFormError("Area (in hectares) must be a positive number greater than 0.");
      return;
    }
    if (!form.registration_date) {
      setFormError("Registration Date is required.");
      return;
    }

    const latVal = form.latitude === "" ? null : Number(form.latitude);
    const lngVal = form.longitude === "" ? null : Number(form.longitude);
    if (latVal !== null && (!Number.isFinite(latVal) || latVal < -90 || latVal > 90)) {
      setFormError("Latitude must be between -90 and 90.");
      return;
    }
    if (lngVal !== null && (!Number.isFinite(lngVal) || lngVal < -180 || lngVal > 180)) {
      setFormError("Longitude must be between -180 and 180.");
      return;
    }

    const payload = {
      name: trimmedName,
      description: trimmedDesc,
      ecosystem_type: form.ecosystem_type,
      location: trimmedLocation,
      area_hectares: areaNum,
      owner_id: Number(form.owner_id) || user.id,
      registration_date: form.registration_date,
      status: form.status,
      latitude: latVal,
      longitude: lngVal,
    };

    setSubmitting(true);
    try {
      if (editingProjectId !== null) {
        const updated = await updateProject(editingProjectId, payload);
        setSuccessMessage(
          `Updated project "${updated.name}" (${updated.project_code}) in SQLite.`
        );
        resetForm();
      } else {
        const created = await createProject(payload);
        setSuccessMessage(
          `Registered project "${created.name}" (${created.project_code}) in SQLite.`
        );
        resetForm();
      }
      await loadProjects();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to save project details."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setListError("");
    setSuccessMessage("");
    try {
      const res = await deleteProject(deleteTarget.id);
      setSuccessMessage(res.message || "Project deleted successfully.");
      if (selectedProject?.id === deleteTarget.id) {
        setSelectedProject(null);
      }
      if (editingProjectId === deleteTarget.id) {
        resetForm();
      }
      setDeleteTarget(null);
      await loadProjects();
    } catch (err) {
      setListError(err instanceof Error ? err.message : "Failed to delete project.");
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="content-stack">
      {/* Summary KPIs */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Registered Projects</div>
          <div className="kpi-value">{metrics.total}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Total Area Covered</div>
          <div className="kpi-value">{metrics.totalArea} ha</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Mangrove Sites</div>
          <div className="kpi-value">{metrics.mangrove}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Seagrass / Salt Marsh</div>
          <div className="kpi-value">
            {metrics.seagrass} / {metrics.saltMarsh}
          </div>
        </div>
      </div>

      {successMessage && (
        <div className="alert-success" role="status">
          <CheckCircle2 size={16} />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Registration / Edit Form */}
      {canCreate ? (
        <section className="section-card">
          <div className="section-header">
            <div>
              <h2 className="section-title">
                {editingProjectId !== null
                  ? `Edit Blue Carbon Project #${editingProjectId}`
                  : "Register Blue Carbon Project"}
              </h2>
              <p className="section-subtitle">
                Enter site metadata and conservation area. Records are validated and stored in SQLite with a SHA-256 integrity hash.
              </p>
            </div>
            <div className="header-actions">
              {editingProjectId !== null && (
                <button type="button" className="btn-small" onClick={resetForm}>
                  Cancel Edit
                </button>
              )}
              <button
                type="button"
                className="btn-refresh"
                onClick={() => setShowForm((prev) => !prev)}
              >
                <FolderPlus size={14} />
                {showForm ? "Hide Form" : "New Project"}
              </button>
            </div>
          </div>

          {showForm && (
            <form className="project-form" onSubmit={handleFormSubmit} noValidate>
              {formError && (
                <div className="alert-error" role="alert">
                  <AlertCircle size={16} />
                  <span>{formError}</span>
                </div>
              )}

              <div className="field-row">
                <div className="field-group">
                  <label htmlFor="proj-name">Project Name *</label>
                  <input
                    id="proj-name"
                    type="text"
                    placeholder="e.g. Pichavaram Mangrove Restoration"
                    value={form.name}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, name: e.target.value }))
                    }
                    required
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="proj-ecosystem">Ecosystem Type *</label>
                  <select
                    id="proj-ecosystem"
                    value={form.ecosystem_type}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        ecosystem_type: e.target.value,
                      }))
                    }
                  >
                    {ECOSYSTEM_TYPES.map((eco) => (
                      <option key={eco} value={eco}>
                        {eco}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field-group">
                <label htmlFor="proj-description">Project Description *</label>
                <textarea
                  id="proj-description"
                  rows={3}
                  placeholder="Describe ecosystem restoration scope, baseline status, and community stewardship..."
                  value={form.description}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                  required
                />
              </div>

              <div className="field-row-3">
                <div className="field-group">
                  <label htmlFor="proj-location">Project Location *</label>
                  <input
                    id="proj-location"
                    type="text"
                    placeholder="e.g. Cuddalore, Tamil Nadu"
                    value={form.location}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, location: e.target.value }))
                    }
                    required
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="proj-area">Area (in hectares) *</label>
                  <input
                    id="proj-area"
                    type="number"
                    min="0.01"
                    step="0.01"
                    placeholder="e.g. 145.5"
                    value={form.area_hectares}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        area_hectares: e.target.value,
                      }))
                    }
                    required
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="proj-owner">Project Owner *</label>
                  {user.role === "admin" ? (
                    <select
                      id="proj-owner"
                      value={form.owner_id}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, owner_id: e.target.value }))
                      }
                    >
                      {owners.map((owner) => (
                        <option key={owner.id} value={String(owner.id)}>
                          {owner.full_name}
                          {owner.organization ? ` (${owner.organization})` : ""}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="proj-owner"
                      type="text"
                      value={`${user.full_name}${
                        user.organization ? ` — ${user.organization}` : ""
                      }`}
                      disabled
                    />
                  )}
                </div>
              </div>

              <div className="field-row-4">
                <div className="field-group">
                  <label htmlFor="proj-date">Registration Date *</label>
                  <input
                    id="proj-date"
                    type="date"
                    value={form.registration_date}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        registration_date: e.target.value,
                      }))
                    }
                    required
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="proj-status">Project Status *</label>
                  <select
                    id="proj-status"
                    value={form.status}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, status: e.target.value }))
                    }
                  >
                    {PROJECT_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="proj-lat">Latitude (Optional)</label>
                  <input
                    id="proj-lat"
                    type="number"
                    step="0.000001"
                    placeholder="e.g. 11.4302"
                    value={form.latitude}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, latitude: e.target.value }))
                    }
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="proj-lng">Longitude (Optional)</label>
                  <input
                    id="proj-lng"
                    type="number"
                    step="0.000001"
                    placeholder="e.g. 79.7745"
                    value={form.longitude}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, longitude: e.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="form-footer">
                <button type="submit" className="btn-primary" disabled={submitting}>
                  {submitting
                    ? "Saving..."
                    : editingProjectId !== null
                    ? "Update Project"
                    : "Register Project"}
                </button>
              </div>
            </form>
          )}
        </section>
      ) : (
        <div className="alert-info">
          <Globe2 size={16} />
          <span>
            Signed in as <strong>{user.role.replace("_", " ")}</strong> — you have read-only access to browse and inspect registered Blue Carbon projects. Project registration is restricted to Project Owners and Admins.
          </span>
        </div>
      )}

      {/* Registered Projects Table */}
      <section className="section-card">
        <div className="section-header">
          <div>
            <h2 className="section-title">Registered Blue Carbon Projects</h2>
            <p className="section-subtitle">
              Search by project name, code, location, or owner, and inspect or manage records.
            </p>
          </div>
          <div className="header-actions">
            {canCreate && !showForm && (
              <button type="button" className="btn-primary-sm" onClick={startNewProject}>
                <FolderPlus size={14} />
                Register Project
              </button>
            )}
            <button
              type="button"
              className="btn-refresh"
              onClick={loadProjects}
              disabled={loading}
            >
              <RefreshCw size={14} />
              {loading ? "Loading..." : "Refresh"}
            </button>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="filter-bar">
          <div className="search-input-wrap">
            <Search size={16} className="search-icon" />
            <input
              type="search"
              aria-label="Search projects"
              placeholder="Search by project name, code, location, or owner..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <select
            aria-label="Filter by ecosystem type"
            value={ecosystemFilter}
            onChange={(e) => setEcosystemFilter(e.target.value)}
          >
            <option value="">All Ecosystems</option>
            {ECOSYSTEM_TYPES.map((eco) => (
              <option key={eco} value={eco}>
                {eco}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by project status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All Statuses</option>
            {PROJECT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          {(searchInput || ecosystemFilter || statusFilter) && (
            <button
              type="button"
              className="btn-small"
              onClick={() => {
                setSearchInput("");
                setEcosystemFilter("");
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
                <th>Code</th>
                <th>Project Name</th>
                <th>Ecosystem</th>
                <th>Location</th>
                <th>Area (ha)</th>
                <th>Project Owner</th>
                <th>Reg. Date</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {projects.map((project) => {
                const editable = canModifyProject(project);
                return (
                  <tr key={project.id}>
                    <td className="mono">{project.project_code}</td>
                    <td>
                      <div className="cell-title">{project.name}</div>
                      <div className="cell-sub">
                        {project.description.length > 64
                          ? `${project.description.slice(0, 64)}...`
                          : project.description}
                      </div>
                    </td>
                    <td>
                      <span className="ecosystem-badge">
                        {project.ecosystem_type === "Mangrove" ? (
                          <Trees size={13} />
                        ) : (
                          <Waves size={13} />
                        )}
                        {project.ecosystem_type}
                      </span>
                    </td>
                    <td>
                      <span className="location-cell">
                        <MapPin size={13} />
                        {project.location}
                      </span>
                    </td>
                    <td className="mono">{Number(project.area_hectares).toFixed(2)}</td>
                    <td>
                      <div>{project.owner_name}</div>
                      {project.owner_organization && (
                        <div className="cell-sub">{project.owner_organization}</div>
                      )}
                    </td>
                    <td className="mono">{project.registration_date}</td>
                    <td>
                      <span className="status-chip">{project.status}</span>
                    </td>
                    <td>
                      <div className="action-group">
                        <button
                          type="button"
                          className="btn-icon"
                          title="View project details"
                          onClick={() => handleViewProject(project.id)}
                          disabled={detailLoading}
                        >
                          <Eye size={15} />
                        </button>
                        {editable && (
                          <>
                            <button
                              type="button"
                              className="btn-icon"
                              title="Edit project"
                              onClick={() => startEditProject(project)}
                            >
                              <Edit3 size={15} />
                            </button>
                            <button
                              type="button"
                              className="btn-icon danger"
                              title="Delete project"
                              onClick={() => setDeleteTarget(project)}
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

              {!loading && projects.length === 0 && (
                <tr>
                  <td colSpan={9} className="empty-cell">
                    {searchInput || ecosystemFilter || statusFilter
                      ? "No projects match your current search or filter."
                      : "No Blue Carbon projects registered yet."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* View Project Detail Modal */}
      {selectedProject && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="modal-header">
              <div>
                <span className="mono modal-code">{selectedProject.project_code}</span>
                <h3 className="modal-title">{selectedProject.name}</h3>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label="Close details"
                onClick={() => setSelectedProject(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              <p className="detail-description">{selectedProject.description}</p>

              <div className="detail-grid">
                <div>
                  <span className="detail-label">Ecosystem Type</span>
                  <strong>{selectedProject.ecosystem_type}</strong>
                </div>
                <div>
                  <span className="detail-label">Location</span>
                  <strong>{selectedProject.location}</strong>
                </div>
                <div>
                  <span className="detail-label">Area</span>
                  <strong>{Number(selectedProject.area_hectares).toFixed(2)} hectares</strong>
                </div>
                <div>
                  <span className="detail-label">Project Owner</span>
                  <strong>
                    {selectedProject.owner_name}
                    {selectedProject.owner_organization
                      ? ` (${selectedProject.owner_organization})`
                      : ""}
                  </strong>
                </div>
                <div>
                  <span className="detail-label">Registration Date</span>
                  <strong className="mono">{selectedProject.registration_date}</strong>
                </div>
                <div>
                  <span className="detail-label">Status</span>
                  <strong>{selectedProject.status}</strong>
                </div>
                <div>
                  <span className="detail-label">Coordinates</span>
                  <strong className="mono">
                    {selectedProject.latitude !== null && selectedProject.longitude !== null
                      ? `${selectedProject.latitude}, ${selectedProject.longitude}`
                      : "Not specified"}
                  </strong>
                </div>
                <div>
                  <span className="detail-label">Blockchain Anchor</span>
                  <strong className="mono">
                    {selectedProject.blockchain_tx_hash || "Off-chain only (pending Stage 6)"}
                  </strong>
                </div>
              </div>

              <div className="hash-box">
                <span className="detail-label">SHA-256 Record Integrity Hash</span>
                <code className="mono">{selectedProject.record_hash || "—"}</code>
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
              <h3 className="modal-title">Confirm Project Deletion</h3>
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
                Delete project <strong>{deleteTarget.name}</strong> (
                <span className="mono">{deleteTarget.project_code}</span>) from SQLite?
                This action cannot be undone.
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
                  {deleting ? "Deleting..." : "Delete Project"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ProjectsPage;
