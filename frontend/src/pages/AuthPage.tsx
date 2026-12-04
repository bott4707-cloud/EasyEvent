import { useState, useEffect, type FormEvent } from "react";
import {
  Lock,
  Mail,
  User,
  Phone,
  AlertCircle,
  Briefcase,
  Sparkles,
  Eye,
  EyeOff,
  ArrowRight,
  KeyRound,
  CheckCircle2,
  Info,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useLanguage } from "../context/LanguageContext";
import { api, ApiError } from "../api/client";
import type { Role } from "../types";
import { Button } from "../components/common/Button";
import { Card } from "../components/common/Card";
import { Input } from "../components/common/Input";

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

interface AuthPageProps {
  initialRole?: Role;
  initialMode?: "signin" | "signup";
  lockRole?: boolean;
  redirectTo?: string;
  navigate: (route: string) => void;
}

export function AuthPage({
  initialRole = "worker",
  initialMode,
  lockRole = false,
  redirectTo,
  navigate,
}: AuthPageProps) {
  const { login, signup } = useAuth();
  const { showToast } = useToast();
  const { t } = useLanguage();

  const [hasAccount] = useState(() => {
    try {
      return localStorage.getItem("easyevent_has_account") === "true";
    } catch {
      return false;
    }
  });

  const [mode, setMode] = useState<"signin" | "signup" | "reset">(() => {
    if (initialMode) return initialMode;
    return hasAccount ? "signin" : "signup";
  });
  const [role, setRole] = useState<Role>(initialRole);

  useEffect(() => {
    setRole(initialRole);
  }, [initialRole]);

  useEffect(() => {
    if (initialMode) {
      setMode(initialMode);
    }
  }, [initialMode]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "info" | "success" | "error";
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);

  useEffect(() => {
    setFeedback(null);
  }, [mode, role]);

  // Password reset state
  const [resetToken, setResetToken] = useState("");
  const [resetRequested, setResetRequested] = useState(false);
  const [newPassword, setNewPassword] = useState("");

  const canSignUp = role !== "admin";

  const formatRoleLabel = (r: Role) =>
    r === "organizer" ? "Event Organizer" : r === "admin" ? "Administrator" : "Event Crew";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !EMAIL_PATTERN.test(cleanEmail)) {
      const msg = "Please enter a valid email address.";
      setFeedback({ type: "error", message: msg });
      showToast(msg, "error");
      return;
    }

    if (mode === "reset") {
      setLoading(true);
      setFeedback({ type: "info", message: "Processing password reset request..." });
      try {
        if (!resetRequested) {
          const res = await api.requestPasswordReset(cleanEmail);
          setResetRequested(true);
          if (res.devResetToken) {
            setResetToken(res.devResetToken);
          }
          const msg = "Password reset token issued. Enter your new password below.";
          setFeedback({ type: "info", message: msg });
          showToast(msg, "info");
        } else {
          if (newPassword.length < 8) {
            const msg = "New password must be at least 8 characters.";
            setFeedback({ type: "error", message: msg });
            showToast(msg, "error");
            setLoading(false);
            return;
          }
          await api.confirmPasswordReset(resetToken, newPassword);
          const msg = "Password reset successful! You can now sign in.";
          setFeedback({ type: "success", message: msg });
          showToast(msg, "success");
          setMode("signin");
          setResetRequested(false);
          setPassword("");
          setNewPassword("");
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Password reset failed.";
        setFeedback({ type: "error", message: msg });
        showToast(msg, "error");
      } finally {
        setLoading(false);
      }
      return;
    }

    if (password.length < 8) {
      const msg = "Password must be at least 8 characters long.";
      setFeedback({ type: "error", message: msg });
      showToast(msg, "error");
      return;
    }

    setLoading(true);

    try {
      if (mode === "signin") {
        setFeedback({ type: "info", message: "Verifying credentials with SANGAM server..." });
        const user = await login(cleanEmail, password);
        const roleLabel = formatRoleLabel(user.role);
        const welcomeMsg =
          user.role !== role
            ? `Signed in as ${user.name} (${roleLabel}). Opening your ${roleLabel} dashboard.`
            : `Welcome back, ${user.name}! Redirecting to your ${roleLabel} dashboard.`;
        setFeedback({ type: "success", message: welcomeMsg });
        showToast(welcomeMsg, "success");
        const targetDest =
          redirectTo &&
          ((user.role === "admin" && redirectTo.startsWith("/admin")) ||
            redirectTo === `/${user.role}`)
            ? redirectTo
            : `/${user.role}`;
        navigate(targetDest);
      } else {
        if (!name.trim()) {
          const msg = "Please enter your full name.";
          setFeedback({ type: "error", message: msg });
          showToast(msg, "error");
          setLoading(false);
          return;
        }
        const cleanPhone = phone.trim().replace(/\D/g, "");
        if (cleanPhone.length !== 10) {
          const msg = "Please enter a valid 10-digit mobile phone number connected to your UPI.";
          setFeedback({ type: "error", message: msg });
          showToast(msg, "error");
          setLoading(false);
          return;
        }
        if (password !== confirmPassword) {
          const msg = "Passwords do not match.";
          setFeedback({ type: "error", message: msg });
          showToast(msg, "error");
          setLoading(false);
          return;
        }
        if (role === "admin") {
          const msg = "Admin accounts cannot be self-registered.";
          setFeedback({ type: "error", message: msg });
          showToast(msg, "error");
          setLoading(false);
          return;
        }

        setFeedback({
          type: "info",
          message: `Creating your ${formatRoleLabel(role)} account on SANGAM...`,
        });

        const user = await signup({
          name: name.trim(),
          email: cleanEmail,
          phone: cleanPhone,
          password,
          role,
        });

        const successMsg = `Account created! Welcome to SANGAM, ${user.name}.`;
        setFeedback({ type: "success", message: successMsg });
        showToast(successMsg, "success");
        navigate(redirectTo === `/${user.role}` ? redirectTo : `/${user.role}`);
      }
    } catch (err: unknown) {
      const apiErr = err instanceof ApiError ? err : null;
      const msg =
        err instanceof TypeError
          ? "Could not reach SANGAM backend server. Wait 20-30s if the server is waking up and retry."
          : err instanceof Error
            ? err.message
            : "Authentication error occurred.";

      if (apiErr?.reason === "account_not_found" && canSignUp) {
        setFeedback({
          type: "error",
          message: msg,
          actionLabel: "Sign Up with this email →",
          onAction: () => {
            setMode("signup");
            setFeedback(null);
          },
        });
      } else if (apiErr?.reason === "invalid_password") {
        setFeedback({
          type: "error",
          message: msg,
          actionLabel: "Reset Password →",
          onAction: () => {
            setMode("reset");
            setResetRequested(false);
            setFeedback(null);
          },
        });
      } else if (apiErr?.reason === "email_exists" || apiErr?.status === 409) {
        setFeedback({
          type: "error",
          message: msg,
          actionLabel: "Log In instead →",
          onAction: () => {
            setMode("signin");
            setFeedback(null);
          },
        });
      } else {
        setFeedback({ type: "error", message: msg });
      }
      showToast(msg, "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page-container">
      <div className="auth-content-box">
        {/* Role Selector Header or Locked Role Banner */}
        {lockRole ? (
          <div className="locked-role-header-bar">
            <span className={`locked-role-indicator role-${role}`}>
              {role === "organizer" ? <Sparkles size={15} /> : <Briefcase size={15} />}
              <span>
                {role === "organizer"
                  ? "Event Organizer Account"
                  : role === "admin"
                    ? "Administrator Access"
                    : "Event Crew Account"}
              </span>
            </span>
            {role !== "admin" && (
              <button
                type="button"
                className="auth-switch-link"
                onClick={() => {
                  if (window.history.length > 1) {
                    window.history.back();
                  } else {
                    navigate("/");
                  }
                }}
              >
                &larr; Back
              </button>
            )}
          </div>
        ) : (
          <div className="auth-role-tabs">
            <button
              type="button"
              className={`role-tab-btn role-worker ${role === "worker" ? "active" : ""}`}
              onClick={() => setRole("worker")}
            >
              <Briefcase size={16} />
              <span>{t("auth_tab_worker")}</span>
            </button>
            <button
              type="button"
              className={`role-tab-btn role-organizer ${role === "organizer" ? "active" : ""}`}
              onClick={() => setRole("organizer")}
            >
              <Sparkles size={16} />
              <span>{t("auth_tab_organizer")}</span>
            </button>
          </div>
        )}

        <Card variant="elevated" className={`auth-card role-themed-${role}`}>
          <div className="auth-card-header">
            <span className={`auth-eyebrow eyebrow-${role}`}>
              {role === "admin"
                ? t("auth_eyebrow_admin")
                : role === "organizer"
                  ? t("auth_eyebrow_organizer")
                  : t("auth_eyebrow_worker")}
            </span>
            <h2 className="auth-title">
              {mode === "reset"
                ? "Reset Your Password"
                : mode === "signin"
                  ? role === "worker"
                    ? t("auth_title_signin_worker")
                    : role === "organizer"
                      ? t("auth_title_signin_organizer")
                      : t("auth_title_signin_admin")
                  : role === "worker"
                    ? t("auth_title_signup_worker")
                    : t("auth_title_signup_organizer")}
            </h2>
            <p className="auth-subtitle">
              {mode === "reset"
                ? "Recover access securely using your registered SANGAM email address."
                : mode === "signin"
                  ? t("auth_sub_signin")
                  : t("auth_sub_signup")}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="auth-form-stack">
            {feedback && (
              <div
                className={`auth-feedback-banner auth-feedback-${feedback.type}`}
                role={feedback.type === "error" ? "alert" : "status"}
                aria-live="polite"
              >
                <div className="auth-feedback-row">
                  {feedback.type === "error" ? (
                    <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                  ) : feedback.type === "success" ? (
                    <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                  ) : (
                    <Info size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                  )}
                  <span>{feedback.message}</span>
                </div>
                {feedback.actionLabel && feedback.onAction && (
                  <button
                    type="button"
                    className="auth-feedback-action-btn"
                    onClick={feedback.onAction}
                  >
                    {feedback.actionLabel}
                  </button>
                )}
              </div>
            )}
            {mode === "signup" && (
              <Input
                label={t("label_fullname")}
                placeholder="e.g. Rohith N"
                icon={<User size={16} />}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            )}

            <Input
              label={t("label_email")}
              type="email"
              placeholder={
                role === "admin"
                  ? "admin@easyevent.in"
                  : role === "organizer"
                    ? "organizer@easyevent.in"
                    : "worker@easyevent.in"
              }
              icon={<Mail size={16} />}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />

            {mode === "signup" && (
              <div className="auth-phone-field-group">
                <Input
                  label="Phone Number"
                  type="tel"
                  placeholder="e.g. 9845011223"
                  icon={<Phone size={16} />}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  required
                />
                <div className="upi-notice-alert-bar">
                  <AlertCircle size={15} className="upi-alert-icon" />
                  <span className="upi-alert-text">
                    Use that Number which is Connected to your UPI id only
                  </span>
                </div>
              </div>
            )}

            {mode !== "reset" && (
              <Input
                label={t("label_password")}
                type={showPassword ? "text" : "password"}
                placeholder="••••••••••••"
                icon={<Lock size={16} />}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                rightElement={
                  <button
                    type="button"
                    className="password-toggle-btn"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                }
              />
            )}

            {mode === "signin" && (
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: -8 }}>
                <button
                  type="button"
                  className="auth-switch-link"
                  style={{ fontSize: "0.8rem" }}
                  onClick={() => {
                    setMode("reset");
                    setResetRequested(false);
                  }}
                >
                  Forgot password?
                </button>
              </div>
            )}

            {mode === "signup" && (
              <Input
                label={t("label_confirm_password")}
                type={showPassword ? "text" : "password"}
                placeholder="••••••••••••"
                icon={<Lock size={16} />}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            )}

            {mode === "reset" && resetRequested && (
              <>
                <div className="upi-notice-alert-bar" style={{ background: "#EEFDF6", borderColor: "#A7F3D0", color: "#065F46" }}>
                  <CheckCircle2 size={15} />
                  <span>Reset token ready. Enter your token &amp; new password.</span>
                </div>
                <Input
                  label="Reset Token"
                  placeholder="Paste reset token"
                  icon={<KeyRound size={16} />}
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  required
                />
                <Input
                  label="New Password (8+ chars)"
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••••••"
                  icon={<Lock size={16} />}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </>
            )}

            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={loading}
              className="w-full btn-purple-gradient auth-submit-btn"
              icon={<ArrowRight size={17} />}
            >
              {mode === "reset"
                ? resetRequested
                  ? "Confirm New Password"
                  : "Send Reset Instructions"
                : mode === "signin"
                  ? role === "organizer"
                    ? t("btn_signin_organizer")
                    : role === "admin"
                      ? t("btn_signin_admin")
                      : t("btn_signin_worker")
                  : t("btn_create_account")}
            </Button>
          </form>

          {mode === "reset" ? (
            <div className="auth-toggle-footer">
              <span className="auth-toggle-prompt">Remembered your password?</span>
              <button
                type="button"
                className="auth-switch-link"
                onClick={() => {
                  setMode("signin");
                  setResetRequested(false);
                }}
              >
                Back to Log In
              </button>
            </div>
          ) : (
            canSignUp && (
              <div className="auth-toggle-footer">
                <span className="auth-toggle-prompt">
                  {mode === "signin" ? "Don't have an account?" : "Already have an account?"}
                </span>
                <button
                  type="button"
                  className="auth-switch-link"
                  onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
                >
                  {mode === "signin" ? "Sign Up here" : "Log In here"}
                </button>
              </div>
            )
          )}
        </Card>

        <div className="auth-back-home-row">
          <button
            type="button"
            className="back-home-link"
            onClick={() => navigate("/")}
          >
            &larr; {t("btn_back_home")}
          </button>
        </div>
      </div>
    </div>
  );
}
