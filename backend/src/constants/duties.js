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
];

// Bengaluru Event Crew Standard Hourly Rates (INR)
export const DUTY_HOURLY_RATES = {
  "Usher / Registration": 200,
  Ushering: 200,
  "Registration & check-in": 200,
  "Stagehand support": 220,
  "Stage Support / AV": 250,
  "AV & technical support": 250,
  "Guest relations": 220,
  "Crowd guidance": 200,
  "Crowd Management": 200,
  "Hospitality Crew": 220,
  Hospitality: 220,
  "Technical Production": 280,
  "Brand Ambassador": 240,
  "Logistics & Setup": 210,
  "Setup & teardown": 210,
  "Catering support": 200,
  Cleanup: 180,
};

export function getDutyHourlyRate(duty = "") {
  if (DUTY_HOURLY_RATES[duty]) return DUTY_HOURLY_RATES[duty];
  const lower = String(duty).toLowerCase();
  for (const [key, rate] of Object.entries(DUTY_HOURLY_RATES)) {
    if (lower.includes(key.toLowerCase()) || key.toLowerCase().includes(lower)) {
      return rate;
    }
  }
  return 200; // default ₹200/hr
}

export function getDutyHourlyRatePaise(duty = "") {
  return getDutyHourlyRate(duty) * 100;
}

export function parseShiftHours(reporting = "09:00 AM", endTime = "05:00 PM") {
  const parseMinutes = (timeStr) => {
    if (!timeStr) return null;
    // Supports "09:00 AM", "4:00 PM", or 24-hour "16:00"
    const ampmMatch = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (ampmMatch) {
      let hour = Number(ampmMatch[1]) % 12;
      if (ampmMatch[3].toUpperCase() === "PM") hour += 12;
      return hour * 60 + Number(ampmMatch[2]);
    }
    const h24Match = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})$/);
    if (h24Match) {
      return Number(h24Match[1]) * 60 + Number(h24Match[2]);
    }
    return null;
  };
  const start = parseMinutes(reporting);
  const end = parseMinutes(endTime);
  if (start === null || end === null) return 8;
  const diffMinutes = (end - start + 1440) % 1440;
  if (diffMinutes === 0) return 8;
  return Math.max(1, Math.round((diffMinutes / 60) * 10) / 10);
}

/**
 * Compute integer paise payout cleanly without floating-point rounding bugs.
 */
export function computeShiftPayoutPaise(reporting, endTime, duty) {
  const hoursTenths = Math.round(parseShiftHours(reporting, endTime) * 10); // e.g. 8.5h -> 85
  const ratePaise = getDutyHourlyRatePaise(duty); // e.g. 20000 paise/hr
  // Divide by 10 then round to nearest 100 paise (1 rupee) so INR display matches cleanly
  const exactPaise = Math.round((hoursTenths * ratePaise) / 10);
  return Math.round(exactPaise / 100) * 100;
}
