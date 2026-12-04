import type { ShiftStatus, Venue } from "../types";

export const DUTIES = [
  "Registration & check-in",
  "Ushering",
  "Guest relations",
  "Setup & teardown",
  "Catering support",
  "AV & technical support",
  "Stagehand support",
  "Crowd guidance",
  "Cleanup",
] as const;

export const PREVIEW_VENUES: Venue[] = [
  {
    name: "Palace Grounds",
    area: "Central Bengaluru",
    capacity: 5000,
    kind: "Outdoor & Heritage Grounds",
    features: ["VIP Pavilion", "Valet Parking", "Large Stage Space", "Power Backup"],
  },
  {
    name: "Garden Pavilion",
    area: "North Bengaluru",
    capacity: 500,
    kind: "Outdoor Lawn & Covered Canopy",
    features: ["Lush Greenery", "Catering Kitchen", "Ambient Lighting"],
  },
  {
    name: "The Assembly Hall",
    area: "Whitefield",
    capacity: 1200,
    kind: "Modern Convention Center",
    features: ["Acoustic Treatment", "High-speed Wi-Fi", "Green Rooms"],
  },
  {
    name: "Bengaluru Palace Courtyard",
    area: "Central Bengaluru",
    capacity: 850,
    kind: "Historic Royal Venue",
    features: ["Grand Architecture", "Heritage Ambience", "Dedicated Security Gate"],
  },
  {
    name: "BIEC Exhibition Centre",
    area: "Tumkur Road / North-West",
    capacity: 10000,
    kind: "Mega Convention & Exhibition Hall",
    features: ["Industrial Loading Docks", "Heavy AV Rigging", "Helipad Access"],
  },
  {
    name: "Cubbon Park Amphitheatre",
    area: "Kasturba Road",
    capacity: 600,
    kind: "Open-air Cultural Pavilion",
    features: ["Natural Canopy", "Central Metro Access", "Public Restrooms"],
  },
];

export function formatDate(value: string): string {
  if (!value) return "";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

export function dateKey(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

export function getShiftCancellationEligibility(shiftDate: string, reportingTime: string): {
  canCancel: boolean;
  hoursRemaining: number;
  message: string;
} {
  let hours = 9;
  let minutes = 0;
  if (reportingTime && reportingTime.includes(":")) {
    const raw = reportingTime.replace(/[^0-9:]/g, "").split(":");
    hours = parseInt(raw[0], 10) || 9;
    minutes = parseInt(raw[1], 10) || 0;
    const isPM = reportingTime.toLowerCase().includes("pm");
    const isAM = reportingTime.toLowerCase().includes("am");
    if (isPM && hours < 12) hours += 12;
    if (isAM && hours === 12) hours = 0;
  }

  const shiftDateTime = new Date(`${shiftDate}T${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:00`);
  const now = new Date();
  const diffHours = (shiftDateTime.getTime() - now.getTime()) / (1000 * 60 * 60);

  if (diffHours > 4) {
    return {
      canCancel: true,
      hoursRemaining: diffHours,
      message: `Free cancellation allowed (${diffHours.toFixed(1)}h remaining). You can cancel up to 4 hours before.`,
    };
  } else if (diffHours > 0) {
    return {
      canCancel: false,
      hoursRemaining: diffHours,
      message: `Cancellation locked (${diffHours.toFixed(1)}h remaining). Shifts cannot be cancelled within 4 hours of reporting time.`,
    };
  } else {
    return {
      canCancel: false,
      hoursRemaining: 0,
      message: `Event is on-site or completed. Cancellation is closed.`,
    };
  }
}

export interface AutoShiftProgressInfo {
  effectiveStatus: ShiftStatus;
  statusBadgeText: string;
  isCancelled: boolean;
  isDidNotAttend: boolean;
  isUpcomingBooked: boolean;
  isOngoingReporting: boolean;
  isCompletedEvent: boolean;
  stepIndex: number;
  steps: {
    key: string;
    label: string;
    desc: string;
    isDone: boolean;
    isCurrent: boolean;
  }[];
  timeCaption: string;
}

export function getAutoShiftProgress(shift: {
  date: string;
  reporting?: string;
  endTime?: string;
  end_time?: string;
  status: ShiftStatus;
  attended?: boolean | null;
}): AutoShiftProgressInfo {
  const isCancelled = shift.status === "Cancelled";
  const isDidNotAttend = shift.status === "Did Not Attend" || shift.attended === false;

  const parseTime = (timeStr?: string, defaultH = 9, defaultM = 0) => {
    if (!timeStr) return { hours: defaultH, minutes: defaultM };
    const raw = timeStr.replace(/[^0-9:]/g, "").split(":");
    let hours = parseInt(raw[0], 10);
    const minutes = parseInt(raw[1], 10) || 0;
    if (isNaN(hours)) hours = defaultH;
    const isPM = timeStr.toLowerCase().includes("pm");
    const isAM = timeStr.toLowerCase().includes("am");
    if (isPM && hours < 12) hours += 12;
    if (isAM && hours === 12) hours = 0;
    return { hours, minutes };
  };

  const { hours: startH, minutes: startM } = parseTime(shift.reporting, 9, 0);
  const startDateTime = new Date(`${shift.date}T${String(startH).padStart(2, "0")}:${String(startM).padStart(2, "0")}:00`);

  const { hours: endH, minutes: endM } = parseTime(shift.endTime || shift.end_time || "05:00 PM", 17, 0);
  const endDateTime = new Date(`${shift.date}T${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}:00`);

  const now = new Date();

  if (isCancelled) {
    return {
      effectiveStatus: "Cancelled",
      statusBadgeText: "Shift Cancelled",
      isCancelled: true,
      isDidNotAttend: false,
      isUpcomingBooked: false,
      isOngoingReporting: false,
      isCompletedEvent: false,
      stepIndex: 0,
      steps: [],
      timeCaption: "Cancelled by crew member",
    };
  }

  if (isDidNotAttend) {
    return {
      effectiveStatus: "Did Not Attend",
      statusBadgeText: "Did Not Attend",
      isCancelled: false,
      isDidNotAttend: true,
      isUpcomingBooked: false,
      isOngoingReporting: false,
      isCompletedEvent: false,
      stepIndex: 0,
      steps: [],
      timeCaption: "Marked no-show by organizer · Payout delayed",
    };
  }

  // Automatic Time-Based Progression
  if (now < startDateTime) {
    // Before event start: Assigned & Booked are automatically verified/checked
    return {
      effectiveStatus: "Accepted",
      statusBadgeText: "Booked & Confirmed",
      isCancelled: false,
      isDidNotAttend: false,
      isUpcomingBooked: true,
      isOngoingReporting: false,
      isCompletedEvent: false,
      stepIndex: 1,
      steps: [
        { key: "Assigned", label: "Assigned", desc: "Auto Verified", isDone: true, isCurrent: false },
        { key: "Booked", label: "Booked", desc: "Auto Checked", isDone: true, isCurrent: true },
        { key: "Reporting", label: "Reporting", desc: `Starts ${shift.reporting || "09:00 AM"}`, isDone: false, isCurrent: false },
        { key: "Completed", label: "Completed Event", desc: `Ends ${shift.endTime || shift.end_time || "05:00 PM"}`, isDone: false, isCurrent: false },
      ],
      timeCaption: `Starts at ${shift.reporting || "09:00 AM"}`,
    };
  }

  if (now >= startDateTime && now < endDateTime) {
    // Event start reached: Automatically active On-Site / Reporting
    return {
      effectiveStatus: "Reporting",
      statusBadgeText: "On-Site Reporting Active",
      isCancelled: false,
      isDidNotAttend: false,
      isUpcomingBooked: false,
      isOngoingReporting: true,
      isCompletedEvent: false,
      stepIndex: 2,
      steps: [
        { key: "Assigned", label: "Assigned", desc: "Auto Verified", isDone: true, isCurrent: false },
        { key: "Booked", label: "Booked", desc: "Auto Checked", isDone: true, isCurrent: false },
        { key: "Reporting", label: "Reporting", desc: "Active On Site", isDone: true, isCurrent: true },
        { key: "Completed", label: "Completed Event", desc: `Ends ${shift.endTime || shift.end_time || "05:00 PM"}`, isDone: false, isCurrent: false },
      ],
      timeCaption: `On-site duty in progress until ${shift.endTime || shift.end_time || "05:00 PM"}`,
    };
  }

  // Event ending time reached: Automatically Completed Event
  return {
    effectiveStatus: "Completed",
    statusBadgeText: "Completed Event",
    isCancelled: false,
    isDidNotAttend: false,
    isUpcomingBooked: false,
    isOngoingReporting: false,
    isCompletedEvent: true,
    stepIndex: 3,
    steps: [
      { key: "Assigned", label: "Assigned", desc: "Auto Verified", isDone: true, isCurrent: false },
      { key: "Booked", label: "Booked", desc: "Auto Checked", isDone: true, isCurrent: false },
      { key: "Reporting", label: "Reporting", desc: "Duty Attended", isDone: true, isCurrent: false },
      { key: "Completed", label: "Completed Event", desc: "Auto Completed ✓", isDone: true, isCurrent: true },
    ],
    timeCaption: `Event completed at ${shift.endTime || shift.end_time || "05:00 PM"}`,
  };
}

export function formatTime(value: string): string {
  if (!value) return "";
  if (value.includes("AM") || value.includes("PM")) return value;
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return value;
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" }).format(
    new Date(2000, 0, 1, hours, minutes),
  );
}

// Bengaluru Event Crew Standard Hourly Rates (INR)
export const DUTY_HOURLY_RATES: Record<string, number> = {
  "Usher / Registration": 200,
  "Ushering": 200,
  "Registration & check-in": 200,
  "Stagehand support": 220,
  "Stage Support / AV": 250,
  "AV & technical support": 250,
  "Guest relations": 220,
  "Crowd guidance": 200,
  "Crowd Management": 200,
  "Hospitality Crew": 220,
  "Hospitality": 220,
  "Technical Production": 280,
  "Brand Ambassador": 240,
  "Logistics & Setup": 210,
  "Cleanup": 180,
};

export function getDutyHourlyRate(duty: string): number {
  if (DUTY_HOURLY_RATES[duty]) return DUTY_HOURLY_RATES[duty];
  const lower = duty.toLowerCase();
  for (const [key, rate] of Object.entries(DUTY_HOURLY_RATES)) {
    if (lower.includes(key.toLowerCase()) || key.toLowerCase().includes(lower)) {
      return rate;
    }
  }
  return 200; // default ₹200/hr
}

export function parseShiftHours(reporting: string, endTime: string): number {
  const parseMinutes = (timeStr: string) => {
    if (!timeStr) return null;
    const match = timeStr.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (!match) return null;
    let hour = Number(match[1]) % 12;
    if (match[3].toUpperCase() === "PM") hour += 12;
    return hour * 60 + Number(match[2]);
  };
  const start = parseMinutes(reporting);
  const end = parseMinutes(endTime);
  if (start === null || end === null) return 8; // default 8h shift
  const diffMinutes = (end - start + 1440) % 1440;
  return Math.max(1, Math.round((diffMinutes / 60) * 10) / 10);
}
