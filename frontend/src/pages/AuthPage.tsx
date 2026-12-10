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
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useLanguage } from "../context/LanguageContext";
import { api, ApiError } from "../api/client";
import type { Role } from "../types";
import { Button } from "../components/common/Button";
import { Card } from "../components/common/Card";
import { Input } from "../components/common/Input";
import { Modal } from "../components/common/Modal";

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

interface AuthPageProps {
  initialRole?: Role;
  initialMode?: "signin" | "signup" | "reset";
  lockRole?: boolean;
  redirectTo?: string;
  recoveryAccessToken?: string;
  onClearRecoveryToken?: () => void;
  navigate: (route: string) => void;
}

export function AuthPage({
  initialRole = "worker",
  initialMode,
  lockRole = false,
  redirectTo,
  recoveryAccessToken = "",
  onClearRecoveryToken,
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
    if (recoveryAccessToken) return "reset";
    if (initialMode) return initialMode;
    return hasAccount ? "signin" : "signup";
  });
  const [role, setRole] = useState<Role>(initialRole);

  useEffect(() => {
    setRole(initialRole);
  }, [initialRole]);

  // Pre-warm the backend server silently while the user fills in auth credentials
  useEffect(() => {
    api.pingHealth().catch(() => {});
  }, []);

  useEffect(() => {
    if (recoveryAccessToken) {
      setMode("reset");
      return;
    }
    if (initialMode) {
      setMode(initialMode);
    }
  }, [initialMode, recoveryAccessToken]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<"google" | "facebook" | null>(null);
  const [oauthProviders, setOauthProviders] = useState({
    googleEnabled: false,
    facebookEnabled: false,
  });

  useEffect(() => {
    api
      .getOAuthProviders()
      .then((res) => setOauthProviders(res))
      .catch(() => {});

    try {
      const params = new URLSearchParams(window.location.search);
      const oauthErr = params.get("oauth_error");
      if (oauthErr) {
        setFeedback({ type: "error", message: oauthErr });
        showToast(oauthErr, "error");
        window.history.replaceState({}, "", window.location.pathname);
      }
    } catch {
      // ignore URL parsing errors
    }
  }, [showToast]);

  const handleSocialAuth = (provider: "google" | "facebook") => {
    const isEnabled =
      provider === "google" ? oauthProviders.googleEnabled : oauthProviders.facebookEnabled;
    if (!isEnabled) {
      const msg = `${provider === "google" ? "Google" : "Facebook"} OAuth is not configured on the backend yet. Configure ${
        provider === "google" ? "GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET" : "FACEBOOK_APP_ID / FACEBOOK_APP_SECRET"
      } in backend environment variables.`;
      setFeedback({ type: "info", message: msg });
      showToast(msg, "info");
      return;
    }
    setOauthLoading(provider);
    const targetRole = role === "organizer" ? "organizer" : "worker";
    window.location.href = api.getOAuthStartUrl(provider, { mode: "login", role: targetRole });
  };
  const [feedback, setFeedback] = useState<{
    type: "info" | "success" | "error";
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(() =>
    recoveryAccessToken
      ? {
          type: "info",
          message: "Recovery link verified! Choose your new password below.",
        }
      : null
  );

  // Password reset state
  const [resetToken, setResetToken] = useState("");
  const [resetRequested, setResetRequested] = useState(false);
  const [resetEmailSent, setResetEmailSent] = useState(false);
  const [resetSupportsPhone, setResetSupportsPhone] = useState(true);
  const [resetPhone, setResetPhone] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(false);

  // Signup eligibility & policy agreement state (dynamic per role)
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [policyModalOpen, setPolicyModalOpen] = useState(false);

  const canSignUp = role !== "admin";

  const formatRoleLabel = (r: Role) =>
    r === "organizer" ? "Event Organizer" : r === "admin" ? "Administrator" : "Event Crew";

  const isResetStepTwo = mode === "reset" && (resetRequested || Boolean(recoveryAccessToken));

  const switchMode = (nextMode: "signin" | "signup" | "reset") => {
    setMode(nextMode);
    setFeedback(null);
    if (nextMode !== "reset") {
      setResetRequested(false);
      setResetEmailSent(false);
      setResetToken("");
      setResetPhone("");
      setNewPassword("");
      setConfirmNewPassword("");
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const cleanEmail = email.trim().toLowerCase();

    if (!(mode === "reset" && recoveryAccessToken)) {
      if (!cleanEmail || !EMAIL_PATTERN.test(cleanEmail)) {
        const msg = "Please enter a valid email address.";
        setFeedback({ type: "error", message: msg });
        showToast(msg, "error");
        return;
      }
    }

    if (mode === "reset") {
      setLoading(true);
      try {
        if (!isResetStepTwo) {
          setFeedback({ type: "info", message: "Checking your SANGAM account..." });
          const res = await api.requestPasswordReset(cleanEmail);
          if (res.accountFound === false) {
            const msg = "No SANGAM account found for this email address.";
            setFeedback({
              type: "error",
              message: msg,
              actionLabel: canSignUp ? "Sign Up instead →" : undefined,
              onAction: canSignUp ? () => switchMode("signup") : undefined,
            });
            showToast(msg, "error");
            return;
          }
          setResetRequested(true);
          setResetEmailSent(Boolean(res.emailSent));
          setResetSupportsPhone(res.supportsPhoneVerification !== false);
          setResetToken(res.devResetToken || "");
          setResetPhone("");
          setNewPassword("");
          setConfirmNewPassword("");
          const msg = res.devResetToken
            ? "Reset verification ready. Choose your new password below."
            : res.emailSent
              ? "Recovery email sent! You can also verify your registered 10-digit mobile below for instant reset."
              : "Account found! Verify your registered 10-digit UPI mobile below to reset your password.";
          setFeedback({ type: "info", message: msg });
          showToast(msg, "info");
        } else {
          if (newPassword.length < 8) {
            const msg = "New password must be at least 8 characters long.";
            setFeedback({ type: "error", message: msg });
            showToast(msg, "error");
            return;
          }
          if (newPassword !== confirmNewPassword) {
            const msg = "New passwords do not match. Please re-enter carefully.";
            setFeedback({ type: "error", message: msg });
            showToast(msg, "error");
            return;
          }

          if (recoveryAccessToken) {
            setFeedback({ type: "info", message: "Updating your password via recovery link..." });
            await api.resetPasswordWithRecoveryToken(recoveryAccessToken, newPassword);
            onClearRecoveryToken?.();
          } else if (resetToken.trim()) {
            setFeedback({ type: "info", message: "Confirming password reset..." });
            await api.confirmPasswordReset(resetToken.trim(), newPassword);
          } else {
            const cleanResetPhone = resetPhone.trim().replace(/\D/g, "");
            if (cleanResetPhone.length !== 10) {
              const msg = "Please enter your registered 10-digit UPI mobile number.";
              setFeedback({ type: "error", message: msg });
              showToast(msg, "error");
              return;
            }
            setFeedback({ type: "info", message: "Verifying your registered mobile and updating password..." });
            await api.resetPasswordWithPhone(cleanEmail, cleanResetPhone, newPassword);
          }

          const msg = "Password updated successfully! Please sign in with your new password.";
          setMode("signin");
          setResetRequested(false);
          setResetEmailSent(false);
          setResetToken("");
          setResetPhone("");
          setPassword("");
          setNewPassword("");
          setConfirmNewPassword("");
          setFeedback({ type: "success", message: msg });
          showToast(msg, "success");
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
        if (!ageConfirmed) {
          const msg = "Please confirm that you are 18 years or older to create an account.";
          setFeedback({ type: "error", message: msg });
          showToast(msg, "error");
          setLoading(false);
          return;
        }
        if (!policyAccepted) {
          const msg = "Please agree to the SANGAM Terms & Platform Policy before continuing.";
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
          ageConfirmed,
          policyAccepted,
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

      if (apiErr?.reason === "account_not_found" && !canSignUp) {
        const adminHint =
          "This email does not match the active ADMIN_EMAIL on the live backend server. Because backend/.env is private (gitignored), update ADMIN_EMAIL, ADMIN_PASSWORD, and SUPABASE_* variables in Render Dashboard → Environment and redeploy.";
        setFeedback({ type: "error", message: adminHint });
        showToast(adminHint, "error");
        setLoading(false);
        return;
      } else if (apiErr?.reason === "account_not_found" && canSignUp) {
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
              onClick={() => {
                setRole("worker");
                setFeedback(null);
              }}
            >
              <Briefcase size={16} />
              <span>{t("auth_tab_worker")}</span>
            </button>
            <button
              type="button"
              className={`role-tab-btn role-organizer ${role === "organizer" ? "active" : ""}`}
              onClick={() => {
                setRole("organizer");
                setFeedback(null);
              }}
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

          {mode !== "reset" && role !== "admin" && (
            <div className="auth-social-section">
              <div className="auth-social-buttons auth-social-icons-row">
                <button
                  type="button"
                  className="auth-social-icon-btn auth-social-google"
                  title="Continue with Google"
                  aria-label="Continue with Google"
                  disabled={Boolean(oauthLoading) || loading}
                  onClick={() => handleSocialAuth("google")}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                </button>

                <button
                  type="button"
                  className="auth-social-icon-btn auth-social-facebook"
                  title="Continue with Facebook"
                  aria-label="Continue with Facebook"
                  disabled={Boolean(oauthLoading) || loading}
                  onClick={() => handleSocialAuth("facebook")}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#1877F2"
                      d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.41c0-3.025 1.792-4.697 4.533-4.697 1.312 0 2.686.235 2.686.235v2.97h-1.513c-1.491 0-1.956.93-1.956 1.886v2.269h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073Z"
                    />
                  </svg>
                </button>
              </div>

              <div className="auth-divider-row">
                <span>OR CONTINUE WITH EMAIL</span>
              </div>
            </div>
          )}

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

            {!(mode === "reset" && recoveryAccessToken) && (
              <div>
                <Input
                  label={t("label_email")}
                  type="email"
                  placeholder={
                    role === "admin"
                      ? "Enter administrator email"
                      : role === "organizer"
                        ? "organizer@easyevent.in"
                        : "worker@easyevent.in"
                  }
                  icon={<Mail size={16} />}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={mode === "reset" && resetRequested}
                  required
                />
                {mode === "reset" && resetRequested && (
                  <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 4 }}>
                    <button
                      type="button"
                      className="auth-switch-link"
                      style={{ fontSize: "0.78rem" }}
                      onClick={() => {
                        setResetRequested(false);
                        setResetEmailSent(false);
                        setResetToken("");
                        setResetPhone("");
                        setNewPassword("");
                        setConfirmNewPassword("");
                        setFeedback(null);
                      }}
                    >
                      Use a different email
                    </button>
                  </div>
                )}
              </div>
            )}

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
                    switchMode("reset");
                  }}
                >
                  Forgot password?
                </button>
              </div>
            )}

            {mode === "signup" && (
              <>
                <Input
                  label={t("label_confirm_password")}
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••••••"
                  icon={<Lock size={16} />}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />

                <div className="auth-agreements-box">
                  <label className="auth-checkbox-row">
                    <input
                      type="checkbox"
                      checked={ageConfirmed}
                      onChange={(e) => setAgeConfirmed(e.target.checked)}
                    />
                    <span>
                      {role === "organizer"
                        ? "I confirm I am 18+ years old and authorized to hire event crew."
                        : "I confirm I am 18+ years old and legally eligible for event crew duties."}
                    </span>
                  </label>

                  <div className="auth-checkbox-row auth-checkbox-policy">
                    <label className="auth-checkbox-label-inline">
                      <input
                        type="checkbox"
                        checked={policyAccepted}
                        onChange={(e) => setPolicyAccepted(e.target.checked)}
                      />
                      <span>
                        I agree to the SANGAM Terms, Privacy &amp;{" "}
                        {role === "organizer" ? "Payout Policy." : "Crew Code of Conduct."}
                      </span>
                    </label>
                    <button
                      type="button"
                      className="auth-policy-link-btn"
                      onClick={() => setPolicyModalOpen(true)}
                    >
                      View Policy
                    </button>
                  </div>
                </div>
              </>
            )}

            {mode === "reset" && !isResetStepTwo && (
              <div className="upi-notice-alert-bar" style={{ background: "#F5F3FF", borderColor: "#DDD6FE", color: "#4C1D95" }}>
                <KeyRound size={15} className="upi-alert-icon" />
                <span className="upi-alert-text">
                  Enter your registered email. We&apos;ll send a recovery link and verify your identity cleanly.
                </span>
              </div>
            )}

            {isResetStepTwo && (
              <>
                <div className="upi-notice-alert-bar" style={{ background: "#EEFDF6", borderColor: "#A7F3D0", color: "#065F46" }}>
                  <CheckCircle2 size={15} />
                  <span>
                    {recoveryAccessToken
                      ? "Recovery link verified! Set your new password below."
                      : resetToken
                        ? "Verification token ready. Enter your new password below."
                        : resetEmailSent
                          ? "Recovery email sent! Or verify your registered 10-digit UPI mobile below for an instant reset."
                          : "Account verified! Enter your registered 10-digit UPI mobile below to set a new password."}
                  </span>
                </div>

                {!recoveryAccessToken && !resetToken && resetSupportsPhone && (
                  <Input
                    label="Registered 10-Digit UPI Mobile *"
                    type="tel"
                    placeholder="e.g. 9845011223"
                    icon={<Phone size={16} />}
                    value={resetPhone}
                    onChange={(e) => setResetPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                    required
                  />
                )}

                <Input
                  label="New Password (8+ chars)"
                  type={showResetPassword ? "text" : "password"}
                  placeholder="••••••••••••"
                  icon={<Lock size={16} />}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  rightElement={
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowResetPassword(!showResetPassword)}
                      aria-label="Toggle new password visibility"
                    >
                      {showResetPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  }
                />

                <Input
                  label="Confirm New Password"
                  type={showResetPassword ? "text" : "password"}
                  placeholder="••••••••••••"
                  icon={<Lock size={16} />}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  required
                  rightElement={
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowResetPassword(!showResetPassword)}
                      aria-label="Toggle confirm password visibility"
                    >
                      {showResetPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  }
                />
                {confirmNewPassword && newPassword !== confirmNewPassword && (
                  <p style={{ margin: "-6px 0 0", fontSize: "0.78rem", color: "#B91C1C", fontWeight: 500 }}>
                    Passwords do not match yet.
                  </p>
                )}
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
                ? isResetStepTwo
                  ? "Update Password"
                  : "Continue to Reset"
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
                  onClearRecoveryToken?.();
                  switchMode("signin");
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
                  onClick={() => switchMode(mode === "signin" ? "signup" : "signin")}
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

      <Modal
        isOpen={policyModalOpen}
        onClose={() => setPolicyModalOpen(false)}
        title={role === "organizer" ? "Organizer Terms & Policy" : "Crew Eligibility & Policy"}
        description="Key platform guidelines required for SANGAM account registration."
        maxWidth="sm"
      >
        <div className="auth-policy-modal-body">
          <ul className="auth-policy-list">
            <li>
              <strong>18+ Age Verification:</strong>{" "}
              {role === "organizer"
                ? "Account holders must be at least 18 years old and authorized to post event shifts and settle crew payments."
                : "Event crew members must be 18 years or older to apply for shifts and work at Bengaluru event venues."}
            </li>
            <li>
              <strong>Verified UPI Mobile Security:</strong>{" "}
              {role === "organizer"
                ? "Your 10-digit mobile verifies organizer ownership and event payment fee collections."
                : "Your UPI-linked 10-digit mobile is locked after signup to ensure payouts reach your verified account safely."}
            </li>
            <li>
              <strong>{role === "organizer" ? "Accurate Shifts & Payouts:" : "Cancellation & Attendance Policy:"}</strong>{" "}
              {role === "organizer"
                ? "Organizers agree to provide accurate venue/shift timings, supervise on-site check-ins fairly, and verify attendance promptly."
                : "Free shift cancellation applies up to 4 hours before reporting time. Repeated unattended shifts may lead to delayed payout review or temporary suspension."}
            </li>
            <li>
              <strong>Data Privacy:</strong> Account details, availability, and optional profile photos are used strictly for SANGAM staffing coordination and payouts.
            </li>
          </ul>
          <div className="modal-actions-row">
            <Button variant="outline" type="button" onClick={() => setPolicyModalOpen(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              type="button"
              className="btn-purple-gradient"
              icon={<ShieldCheck size={15} />}
              onClick={() => {
                setAgeConfirmed(true);
                setPolicyAccepted(true);
                setPolicyModalOpen(false);
                showToast("18+ eligibility & platform policy accepted.", "success");
              }}
            >
              I Agree &amp; Accept
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
