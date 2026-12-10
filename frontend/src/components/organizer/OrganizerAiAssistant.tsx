import { useState } from "react";
import { Sparkles, FileText, ClipboardList, BellRing, Check, Copy, Loader2 } from "lucide-react";
import { api } from "../../api/client";
import { useToast } from "../../context/ToastContext";
import type {
  AiEventDescriptionResult,
  AiEventPlanningResult,
  AiNotificationDraftResult,
} from "../../types";
import { Card } from "../common/Card";
import { Button } from "../common/Button";
import { Input, Textarea } from "../common/Input";

interface OrganizerAiAssistantProps {
  defaultTitle?: string;
  defaultVenue?: string;
  defaultDate?: string;
  defaultDuty?: string;
  defaultRequiredCrew?: number;
  onApplyDescription?: (payload: {
    description: string;
    briefingNotes: string;
  }) => void;
}

type AiToolTab = "description" | "planning" | "notification";

export function OrganizerAiAssistant({
  defaultTitle = "",
  defaultVenue = "",
  defaultDate = "",
  defaultDuty = "",
  defaultRequiredCrew = 10,
  onApplyDescription,
}: OrganizerAiAssistantProps) {
  const { showToast } = useToast();
  const [tab, setTab] = useState<AiToolTab>("description");
  const [loading, setLoading] = useState(false);

  // Shared / description fields
  const [title, setTitle] = useState(defaultTitle);
  const [category, setCategory] = useState("Exhibition & Conference");
  const [venue, setVenue] = useState(defaultVenue);
  const [date, setDate] = useState(defaultDate);
  const [objectives, setObjectives] = useState("");
  const [requiredInfo, setRequiredInfo] = useState("");
  const [notes, setNotes] = useState("");

  // Notification draft fields
  const [audience, setAudience] = useState<"worker" | "organizer" | "all">("worker");
  const [topic, setTopic] = useState("Reporting Instructions & Shift Reminder");
  const [reportingTime, setReportingTime] = useState("08:30");

  // Editable AI previews
  const [descResult, setDescResult] = useState<AiEventDescriptionResult | null>(null);
  const [editableDesc, setEditableDesc] = useState("");
  const [planResult, setPlanResult] = useState<AiEventPlanningResult | null>(null);
  const [notifResult, setNotifResult] = useState<AiNotificationDraftResult | null>(null);
  const [editableNotifMsg, setEditableNotifMsg] = useState("");

  const activeTitle = title || defaultTitle || "Bengaluru Event";
  const activeVenue = venue || defaultVenue;
  const activeDate = date || defaultDate;

  const handleGenerateDescription = async () => {
    setLoading(true);
    try {
      const res = await api.generateAiEventDescription({
        title: activeTitle,
        category,
        venue: activeVenue,
        date: activeDate,
        objectives,
        requiredInfo,
      });
      setDescResult(res);
      setEditableDesc(
        `${res.description}\n\nSummary: ${res.summary}\n\nChecklist:\n- ${res.checklist.join("\n- ")}`
      );
      showToast("Gemini AI generated an event description draft. Review and edit before applying.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gemini AI request failed.", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleGeneratePlanning = async () => {
    setLoading(true);
    try {
      const res = await api.generateAiEventPlanning({
        title: activeTitle,
        category,
        venue: activeVenue,
        date: activeDate,
        duties: defaultDuty,
        requiredCrew: defaultRequiredCrew,
        notes,
      });
      setPlanResult(res);
      showToast("Gemini AI generated an operational planning checklist.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gemini AI planning failed.", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateNotification = async () => {
    setLoading(true);
    try {
      const res = await api.generateAiNotificationDraft({
        audience,
        topic,
        eventTitle: activeTitle,
        eventDate: activeDate,
        venue: activeVenue,
        reportingTime,
        extraContext: notes,
      });
      setNotifResult(res);
      setEditableNotifMsg(res.message);
      showToast("Notification draft ready for review.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gemini AI draft failed.", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast("Copied draft to clipboard.", "success");
    } catch {
      showToast("Unable to copy automatically; select and copy manually.", "info");
    }
  };

  return (
    <Card className="ai-assistant-card" style={{ marginTop: 16 }}>
      <div className="section-header-row" style={{ flexWrap: "wrap", gap: 12, marginBottom: 14 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: "1.02rem", fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
            <Sparkles size={18} color="#6D28D9" />
            <span>Gemini AI Event Assistant</span>
          </h3>
          <p style={{ margin: "4px 0 0", fontSize: "0.82rem", color: "#64748B" }}>
            Optional AI drafting &amp; planning suggestions. Nothing is published or sent until you review and approve.
          </p>
        </div>

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <Button
            type="button"
            size="sm"
            variant={tab === "description" ? "primary" : "outline"}
            icon={<FileText size={14} />}
            onClick={() => setTab("description")}
          >
            Event Description
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tab === "planning" ? "primary" : "outline"}
            icon={<ClipboardList size={14} />}
            onClick={() => setTab("planning")}
          >
            Planning Checklist
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tab === "notification" ? "primary" : "outline"}
            icon={<BellRing size={14} />}
            onClick={() => setTab("notification")}
          >
            Notification Draft
          </Button>
        </div>
      </div>

      <div className="ai-assistant-grid">
        <Input
          label="Event Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={defaultTitle || "e.g., Bengaluru Grand Exhibition"}
        />
        <Input
          label="Category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          placeholder="Exhibition, Conference, Gala..."
        />
        <Input
          label="Venue / Location"
          value={venue}
          onChange={(e) => setVenue(e.target.value)}
          placeholder={defaultVenue || "e.g., BIEC, Tumkur Road"}
        />
        <Input
          label="Event Date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>

      {tab === "description" && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="ai-assistant-grid">
            <Input
              label="Event Objectives"
              value={objectives}
              onChange={(e) => setObjectives(e.target.value)}
              placeholder="Smooth attendee check-in, VIP lounge coordination..."
            />
            <Input
              label="Required Crew Info"
              value={requiredInfo}
              onChange={(e) => setRequiredInfo(e.target.value)}
              placeholder="Dress code, reporting gate, ID card..."
            />
          </div>
          <div>
            <Button
              type="button"
              variant="primary"
              className="btn-purple-gradient"
              disabled={loading}
              icon={loading ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
              onClick={handleGenerateDescription}
            >
              {loading ? "Generating Draft..." : "Generate Event Description"}
            </Button>
          </div>

          {descResult && (
            <div className="ai-preview-box">
              <Textarea
                label="Editable AI Draft (Preview & Edit Before Applying)"
                rows={5}
                value={editableDesc}
                onChange={(e) => setEditableDesc(e.target.value)}
              />
              {descResult.promotionalText && (
                <p style={{ fontSize: "0.82rem", color: "#475569", margin: "8px 0" }}>
                  <strong>Promo Line:</strong> {descResult.promotionalText}
                </p>
              )}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                {onApplyDescription && (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    icon={<Check size={14} />}
                    onClick={() => {
                      onApplyDescription({
                        description: editableDesc,
                        briefingNotes: editableDesc,
                      });
                      showToast("Applied edited draft to your Event Briefing field.", "success");
                    }}
                  >
                    Approve &amp; Apply to Event Form
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  icon={<Copy size={14} />}
                  onClick={() => handleCopy(editableDesc)}
                >
                  Copy Draft
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "planning" && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
          <Input
            label="Operational Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Shift timings, gate access, stage handover..."
          />
          <div>
            <Button
              type="button"
              variant="primary"
              className="btn-purple-gradient"
              disabled={loading}
              icon={loading ? <Loader2 size={15} className="spin" /> : <ClipboardList size={15} />}
              onClick={handleGeneratePlanning}
            >
              {loading ? "Planning..." : "Generate Operational Plan"}
            </Button>
          </div>

          {planResult && (
            <div className="ai-preview-box">
              <div style={{ fontSize: "0.85rem", lineHeight: 1.5 }}>
                <strong>Preparation Checklist:</strong>
                <ul style={{ margin: "6px 0 10px 18px" }}>
                  {planResult.preparationChecklist.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
                {planResult.reportingInstructions && (
                  <p style={{ margin: "6px 0" }}>
                    <strong>Reporting Instructions:</strong> {planResult.reportingInstructions}
                  </p>
                )}
                {planResult.crewRoleDescriptions.length > 0 && (
                  <div>
                    <strong>Suggested Crew Roles:</strong>
                    <ul style={{ margin: "6px 0 0 18px" }}>
                      {planResult.crewRoleDescriptions.map((r, i) => (
                        <li key={i}>
                          <strong>{r.role}:</strong> {r.responsibilities}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "notification" && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="ai-assistant-grid">
            <Input
              label="Notification Topic"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Reporting reminder, schedule change..."
            />
            <Input
              label="Reporting Time"
              value={reportingTime}
              onChange={(e) => setReportingTime(e.target.value)}
              placeholder="08:30 AM"
            />
            <div className="input-group">
              <label className="input-label">Audience</label>
              <select
                className="input-field"
                value={audience}
                onChange={(e) => setAudience(e.target.value as "worker" | "organizer" | "all")}
              >
                <option value="worker">Confirmed Crew</option>
                <option value="organizer">Organizers</option>
                <option value="all">All Event Participants</option>
              </select>
            </div>
          </div>
          <div>
            <Button
              type="button"
              variant="primary"
              className="btn-purple-gradient"
              disabled={loading}
              icon={loading ? <Loader2 size={15} className="spin" /> : <BellRing size={15} />}
              onClick={handleGenerateNotification}
            >
              {loading ? "Drafting..." : "Generate Notification Draft"}
            </Button>
          </div>

          {notifResult && (
            <div className="ai-preview-box">
              <div style={{ fontWeight: 700, fontSize: "0.9rem", marginBottom: 6 }}>
                Subject: {notifResult.title}
              </div>
              <Textarea
                label="Editable Message Draft"
                rows={4}
                value={editableNotifMsg}
                onChange={(e) => setEditableNotifMsg(e.target.value)}
              />
              <div style={{ marginTop: 8 }}>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  icon={<Copy size={14} />}
                  onClick={() => handleCopy(`${notifResult.title}\n\n${editableNotifMsg}`)}
                >
                  Copy Approved Message
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
