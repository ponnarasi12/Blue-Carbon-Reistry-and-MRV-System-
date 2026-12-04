import { useMemo, useState } from "react";
import { AlertCircle, Eye, EyeOff, Lock, ShieldCheck, UserPlus } from "lucide-react";
import { loginAccount, registerAccount } from "../api/client";

function AuthPanel({ roles, bootstrapStatus, onAuthenticated }) {
  const [mode, setMode] = useState("login");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [loginForm, setLoginForm] = useState({
    email: "",
    password: "",
  });

  const [registerForm, setRegisterForm] = useState({
    full_name: "",
    email: "",
    organization: "",
    role: "project_owner",
    password: "",
    confirmPassword: "",
  });

  const selectedRoleInfo = useMemo(
    () => roles.find((item) => item.role === registerForm.role),
    [roles, registerForm.role]
  );

  const adminLocked = Boolean(bootstrapStatus?.has_admin);

  function switchMode(nextMode) {
    setMode(nextMode);
    setError("");
  }

  async function handleLoginSubmit(event) {
    event.preventDefault();
    setError("");

    const email = loginForm.email.trim();
    if (!email || !loginForm.password) {
      setError("Please enter both your email address and password.");
      return;
    }

    setSubmitting(true);
    try {
      const authData = await loginAccount({
        email,
        password: loginForm.password,
      });
      onAuthenticated(authData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegisterSubmit(event) {
    event.preventDefault();
    setError("");

    const fullName = registerForm.full_name.trim();
    const email = registerForm.email.trim();
    if (fullName.length < 2) {
      setError("Full name must be at least 2 characters.");
      return;
    }
    if (!email || !email.includes("@")) {
      setError("Please provide a valid email address.");
      return;
    }
    if (registerForm.password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (registerForm.password !== registerForm.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const authData = await registerAccount({
        full_name: fullName,
        email,
        organization: registerForm.organization.trim() || null,
        role: registerForm.role,
        password: registerForm.password,
      });
      onAuthenticated(authData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-card">
      <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "login"}
          className={`auth-tab ${mode === "login" ? "active" : ""}`}
          onClick={() => switchMode("login")}
        >
          <Lock size={15} />
          Sign In
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "register"}
          className={`auth-tab ${mode === "register" ? "active" : ""}`}
          onClick={() => switchMode("register")}
        >
          <UserPlus size={15} />
          Create Account
        </button>
      </div>

      {error && (
        <div className="alert-error" role="alert">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {mode === "login" ? (
        <form className="auth-form" onSubmit={handleLoginSubmit} noValidate>
          <div className="field-group">
            <label htmlFor="login-email">Email Address</label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder="name@organization.org"
              value={loginForm.email}
              onChange={(e) =>
                setLoginForm((prev) => ({ ...prev, email: e.target.value }))
              }
              required
            />
          </div>

          <div className="field-group">
            <label htmlFor="login-password">Password</label>
            <div className="password-wrap">
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter your password"
                value={loginForm.password}
                onChange={(e) =>
                  setLoginForm((prev) => ({ ...prev, password: e.target.value }))
                }
                required
              />
              <button
                type="button"
                className="icon-toggle"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? "Signing In..." : "Sign In to Registry"}
          </button>
        </form>
      ) : (
        <form className="auth-form" onSubmit={handleRegisterSubmit} noValidate>
          <div className="field-row">
            <div className="field-group">
              <label htmlFor="reg-name">Full Name</label>
              <input
                id="reg-name"
                type="text"
                autoComplete="name"
                placeholder="e.g. Dr. Maya Nair"
                value={registerForm.full_name}
                onChange={(e) =>
                  setRegisterForm((prev) => ({ ...prev, full_name: e.target.value }))
                }
                required
              />
            </div>

            <div className="field-group">
              <label htmlFor="reg-org">Organization (Optional)</label>
              <input
                id="reg-org"
                type="text"
                placeholder="e.g. Coastal Restoration Trust"
                value={registerForm.organization}
                onChange={(e) =>
                  setRegisterForm((prev) => ({
                    ...prev,
                    organization: e.target.value,
                  }))
                }
              />
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="reg-email">Email Address</label>
            <input
              id="reg-email"
              type="email"
              autoComplete="email"
              placeholder="name@organization.org"
              value={registerForm.email}
              onChange={(e) =>
                setRegisterForm((prev) => ({ ...prev, email: e.target.value }))
              }
              required
            />
          </div>

          <div className="field-group">
            <label htmlFor="reg-role">System Role</label>
            <select
              id="reg-role"
              value={registerForm.role}
              onChange={(e) =>
                setRegisterForm((prev) => ({ ...prev, role: e.target.value }))
              }
            >
              {roles.map((item) => {
                const disabled = item.role === "admin" && adminLocked;
                return (
                  <option key={item.role} value={item.role} disabled={disabled}>
                    {item.label}
                    {disabled ? " (Assigned by existing Admin)" : ""}
                  </option>
                );
              })}
            </select>
            {selectedRoleInfo && (
              <div className="role-hint">
                <ShieldCheck size={14} />
                <span>{selectedRoleInfo.description}</span>
              </div>
            )}
            {!adminLocked && (
              <p className="field-note">
                No Admin exists yet—you can register the initial Administrator account now.
              </p>
            )}
          </div>

          <div className="field-row">
            <div className="field-group">
              <label htmlFor="reg-password">Password (min 8 chars)</label>
              <div className="password-wrap">
                <input
                  id="reg-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                  value={registerForm.password}
                  onChange={(e) =>
                    setRegisterForm((prev) => ({
                      ...prev,
                      password: e.target.value,
                    }))
                  }
                  required
                />
                <button
                  type="button"
                  className="icon-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="reg-confirm">Confirm Password</label>
              <input
                id="reg-confirm"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Re-enter password"
                value={registerForm.confirmPassword}
                onChange={(e) =>
                  setRegisterForm((prev) => ({
                    ...prev,
                    confirmPassword: e.target.value,
                  }))
                }
                required
              />
            </div>
          </div>

          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? "Creating Account..." : "Register Account"}
          </button>
        </form>
      )}
    </div>
  );
}

export default AuthPanel;
