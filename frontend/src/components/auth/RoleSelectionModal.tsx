import { CalendarDays, Users, ArrowRight } from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";
import { Modal } from "../common/Modal";
import { Button } from "../common/Button";

interface RoleSelectionModalProps {
  isOpen: boolean;
  mode?: "signin" | "signup";
  onClose: () => void;
  onSelectRole: (role: "organizer" | "worker") => void;
  onSwitchMode?: (mode: "signin" | "signup") => void;
  onAdminLogin?: () => void;
}

export function RoleSelectionModal({
  isOpen,
  mode = "signup",
  onClose,
  onSelectRole,
  onSwitchMode,
  onAdminLogin,
}: RoleSelectionModalProps) {
  const { t } = useLanguage();
  const isSignin = mode === "signin";

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isSignin ? t("nav_login") : t("role_modal_title")}
      description={
        isSignin
          ? "Welcome back to EasyEvent! Choose your account type to log in."
          : t("role_modal_subtitle")
      }
      maxWidth="lg"
    >
      <div className="role-selection-grid" role="group" aria-label="Account Role Selection">
        {/* Option 1: Event Organizer */}
        <div
          className="role-choice-card organizer"
          role="button"
          tabIndex={0}
          onClick={() => onSelectRole("organizer")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onSelectRole("organizer");
            }
          }}
        >
          <div className="role-choice-top">
            <div className="role-choice-icon organizer">
              <CalendarDays size={26} />
            </div>
            <span className="role-choice-tag">{t("nav_organizer")}</span>
          </div>

          <h3 className="role-choice-title">{t("role_org_title")}</h3>
          <p className="role-choice-desc">
            {t("role_org_desc")}
          </p>

          <Button
            type="button"
            variant="primary"
            className="w-full btn-purple-gradient role-choice-cta"
            icon={<ArrowRight size={16} />}
            onClick={(e) => {
              e.stopPropagation();
              onSelectRole("organizer");
            }}
          >
            {isSignin ? t("btn_signin_organizer") : t("role_org_cta")}
          </Button>
        </div>

        {/* Option 2: Event Crew */}
        <div
          className="role-choice-card crew"
          role="button"
          tabIndex={0}
          onClick={() => onSelectRole("worker")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onSelectRole("worker");
            }
          }}
        >
          <div className="role-choice-top">
            <div className="role-choice-icon crew">
              <Users size={26} />
            </div>
            <span className="role-choice-tag">{t("nav_crews")}</span>
          </div>

          <h3 className="role-choice-title">{t("role_crew_title")}</h3>
          <p className="role-choice-desc">
            {t("role_crew_desc")}
          </p>

          <Button
            type="button"
            variant="outline"
            className="w-full role-choice-cta crew-outline"
            icon={<ArrowRight size={16} />}
            onClick={(e) => {
              e.stopPropagation();
              onSelectRole("worker");
            }}
          >
            {isSignin ? t("btn_signin_worker") : t("role_crew_cta")}
          </Button>
        </div>
      </div>

      {(onSwitchMode || (isSignin && onAdminLogin)) && (
        <div
          style={{
            marginTop: 18,
            paddingTop: 14,
            borderTop: "1px dashed var(--border-subtle)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
            fontSize: "0.86rem",
          }}
        >
          {onSwitchMode && (
            <button
              type="button"
              className="auth-switch-link"
              onClick={() => onSwitchMode(isSignin ? "signup" : "signin")}
            >
              {isSignin
                ? "New to EasyEvent? Create a new account"
                : "Already have an account? Log In"}
            </button>
          )}
          {isSignin && onAdminLogin && (
            <button
              type="button"
              className="auth-switch-link"
              onClick={onAdminLogin}
            >
              {t("nav_admin")} &rarr;
            </button>
          )}
        </div>
      )}
    </Modal>
  );
}
