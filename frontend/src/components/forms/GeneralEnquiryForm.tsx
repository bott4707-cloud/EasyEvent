import { useState, useEffect, useRef, type FormEvent } from "react";
import { Lock, Mail, Send } from "lucide-react";
import { Button } from "../common/Button";
import { Input, Textarea } from "../common/Input";
import { useToast } from "../../context/ToastContext";
import { useLanguage } from "../../context/LanguageContext";
import { useAuth } from "../../context/AuthContext";

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const WEBSITE_RECEIVER_EMAIL = "hellosangamevent@gmail.com";

export function GeneralEnquiryForm({
  initialSubject = "",
  initialMessage = "",
}: {
  initialSubject?: string;
  initialMessage?: string;
}) {
  const { showToast } = useToast();
  const { t } = useLanguage();
  const { currentUser } = useAuth();
  const [name, setName] = useState(currentUser?.name || "");
  const [senderEmail, setSenderEmail] = useState(currentUser?.email || "");
  const [subject, setSubject] = useState(initialSubject);
  const [message, setMessage] = useState(initialMessage);
  const syncedUserIdRef = useRef<string | null>(currentUser?.id || null);

  useEffect(() => {
    if (currentUser && syncedUserIdRef.current !== currentUser.id) {
      syncedUserIdRef.current = currentUser.id;
      setName((prev) => prev || currentUser.name || "");
      setSenderEmail((prev) => prev || currentUser.email || "");
    }
  }, [currentUser]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !EMAIL_PATTERN.test(senderEmail.trim())) {
      showToast("Please enter your name and a valid sender email address.", "error");
      return;
    }
    if (!subject.trim() || !message.trim()) {
      showToast("Please write a subject and your question.", "error");
      return;
    }

    const fields: [string, string][] = [
      ["From", name.trim()],
      ["Sender Email", senderEmail.trim()],
      ["Receiver Email", WEBSITE_RECEIVER_EMAIL],
      ["Subject", subject.trim()],
      ["Message", message.trim()],
    ];

    const body = fields.map(([k, v]) => `${k}: ${v}`).join("\n");
    window.location.href = `mailto:${WEBSITE_RECEIVER_EMAIL}?subject=${encodeURIComponent(
      `SANGAM Enquiry: ${subject.trim()}`
    )}&body=${encodeURIComponent(body)}`;

    showToast("Email draft prepared in your email app. Review and send!");
  }

  return (
    <form className="form-grid" onSubmit={handleSubmit}>
      <Input
        label={t("label_your_name")}
        placeholder="e.g. Priya Sharma"
        value={name}
        onChange={(e) => setName(e.target.value)}
        required
      />
      <Input
        label="Sender Email *"
        type="email"
        icon={<Mail size={14} />}
        placeholder="you@example.com"
        value={senderEmail}
        onChange={(e) => setSenderEmail(e.target.value)}
        required
      />
      <Input
        label="Receiver Email (Website Email)"
        type="email"
        icon={<Lock size={14} />}
        value={WEBSITE_RECEIVER_EMAIL}
        readOnly
        aria-readonly="true"
        helper="Auto-filled website receiver email (read-only)."
        required
      />
      <Input
        label={t("label_subject")}
        className="full-width"
        placeholder="e.g. Question regarding crew booking in Whitefield"
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
        required
      />
      <Textarea
        label={t("label_message")}
        className="full-width"
        placeholder="Tell us what you need or what question you have..."
        rows={4}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        required
      />
      <div className="full-width form-actions">
        <Button variant="primary" type="submit" icon={<Send size={16} />}>
          {t("btn_send_email")}
        </Button>
      </div>
    </form>
  );
}
