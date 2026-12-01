import { CalendarDays, Users, ArrowRight } from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";
import { Modal } from "../common/Modal";
import { Button } from "../common/Button";

interface RoleSelectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectRole: (role: "organizer" | "worker") => void;
}

export function RoleSelectionModal({
  isOpen,
  onClose,
  onSelectRole,
}: RoleSelectionModalProps) {
  const { t } = useLanguage();

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t("role_modal_title")}
      description={t("role_modal_subtitle")}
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
            {t("role_org_cta")}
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
            {t("role_crew_cta")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
