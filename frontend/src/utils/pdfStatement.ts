import { jsPDF } from "jspdf";
import { formatDate, getDutyHourlyRate, parseShiftHours } from "../data/mockData";
import type { Shift } from "../types";

export interface EarningsPdfOptions {
  workerName: string;
  workerEmail: string;
  upiNumber: string;
  todayDailyEarnings: number;
  totalEarned: number;
  attendedShifts: Shift[];
  generatedDateKey: string;
}

function formatInrText(amount: number): string {
  return `Rs. ${Math.round(amount).toLocaleString("en-IN")}`;
}

export function generateCrewEarningsPdf(opts: EarningsPdfOptions): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  // Header Banner (EasyEvent Purple)
  doc.setFillColor(81, 65, 201); // #5141C9
  doc.rect(0, 0, pageWidth, 34, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("EASYEVENT", margin, 14);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text("Verified Crew Attendance, Timing & Earnings Statement", margin, 22);

  const generatedLabel = `Generated: ${new Date().toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  })}`;
  doc.setFontSize(8.5);
  doc.text(generatedLabel, pageWidth - margin, 14, { align: "right" });
  doc.text("Bengaluru Crew Hub", pageWidth - margin, 22, { align: "right" });

  // Crew Profile Box
  let y = 42;
  doc.setFillColor(250, 248, 255); // #FAF8FF
  doc.setDrawColor(216, 200, 245); // #D8C8F5
  doc.roundedRect(margin, y, contentWidth, 24, 3, 3, "FD");

  doc.setTextColor(40, 34, 53); // #282235
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(`Crew Member: ${opts.workerName || "Crew Member"}`, margin + 5, y + 8);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(90, 82, 112);
  doc.text(`Email: ${opts.workerEmail || "-"}`, margin + 5, y + 15);
  doc.text(`UPI Number: ${opts.upiNumber || "Not Linked"}`, margin + 5, y + 20.5);

  // Compute totals cleanly across attended shifts
  const rowsData = opts.attendedShifts.map((shift, index) => {
    const startTime = shift.reporting || "09:00 AM";
    const endTime = shift.endTime || shift.end_time || "05:00 PM";
    const hours = parseShiftHours(startTime, endTime);
    const rate = getDutyHourlyRate(shift.duty);
    const payout = Math.round(hours * rate);
    const isReporting = shift.status === "Reporting";
    const statusLabel = isReporting
      ? "In Progress"
      : shift.payoutStatus === "Paid"
        ? "Paid & Verified"
        : "Credited";
    return {
      idx: String(index + 1),
      title: shift.title,
      venue: shift.venue,
      date: formatDate(shift.date),
      timeRange: `${startTime} - ${endTime}`,
      hoursText: `${hours.toFixed(1)} hrs`,
      duty: shift.duty,
      payment: formatInrText(payout),
      rateNote: `(${formatInrText(rate)}/hr)`,
      status: statusLabel,
      payoutNum: payout,
      hoursNum: hours,
    };
  });

  const totalHours = rowsData.reduce((acc, r) => acc + r.hoursNum, 0);

  // KPI Summary Cards (3 side by side)
  y += 30;
  const gap = 4;
  const cardW = (contentWidth - gap * 2) / 3;

  const kpis = [
    {
      label: "TOTAL EARNED",
      value: formatInrText(opts.totalEarned),
      sub: `Today: ${formatInrText(opts.todayDailyEarnings)}`,
      accent: [81, 65, 201] as [number, number, number],
    },
    {
      label: "EVENTS ATTENDED",
      value: `${opts.attendedShifts.length}`,
      sub: "Completed / Active Shifts",
      accent: [5, 150, 105] as [number, number, number],
    },
    {
      label: "TOTAL HOURS LOGGED",
      value: `${totalHours.toFixed(1)} hrs`,
      sub: "Verified Reporting Time",
      accent: [121, 84, 184] as [number, number, number],
    },
  ];

  kpis.forEach((kpi, i) => {
    const cx = margin + i * (cardW + gap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(225, 218, 240);
    doc.roundedRect(cx, y, cardW, 22, 2.5, 2.5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(115, 107, 138);
    doc.text(kpi.label, cx + 4, y + 6.5);

    doc.setFontSize(13);
    doc.setTextColor(kpi.accent[0], kpi.accent[1], kpi.accent[2]);
    doc.text(kpi.value, cx + 4, y + 13.5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(115, 107, 138);
    doc.text(kpi.sub, cx + 4, y + 19);
  });

  // Table Section Title
  y += 30;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(40, 34, 53);
  doc.text("Attended Events, Shift Timings & Payments", margin, y);
  y += 4;

  // Column x-offsets (total width = 182mm on A4 portrait with 14mm margins)
  const cols = {
    num: margin + 2,
    event: margin + 10,
    date: margin + 70,
    time: margin + 96,
    duty: margin + 132,
    pay: margin + 157,
    status: margin + 180,
  };

  const drawTableHeader = (headerY: number) => {
    doc.setFillColor(233, 223, 255); // #E9DFFF
    doc.rect(margin, headerY, contentWidth, 9, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(40, 34, 53);
    doc.text("#", cols.num, headerY + 6);
    doc.text("Event & Venue", cols.event, headerY + 6);
    doc.text("Date", cols.date, headerY + 6);
    doc.text("Shift Time", cols.time, headerY + 6);
    doc.text("Duty", cols.duty, headerY + 6);
    doc.text("Payment", cols.pay, headerY + 6);
    doc.text("Status", cols.status, headerY + 6, { align: "right" });
  };

  drawTableHeader(y);
  y += 9;

  if (rowsData.length === 0) {
    doc.setDrawColor(230, 225, 240);
    doc.rect(margin, y, contentWidth, 16, "S");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(115, 107, 138);
    doc.text(
      "No attended shifts logged yet. Completed events with timings & payouts will appear here.",
      pageWidth / 2,
      y + 10,
      { align: "center" }
    );
    y += 18;
  } else {
    rowsData.forEach((row, index) => {
      const titleLines = doc.splitTextToSize(row.title, 56) as string[];
      const venueLines = doc.splitTextToSize(row.venue, 56) as string[];
      const lineCount = Math.max(titleLines.length + venueLines.length, 2);
      const rowHeight = Math.max(13, lineCount * 4 + 5);

      if (y + rowHeight > pageHeight - 28) {
        doc.addPage();
        y = 16;
        drawTableHeader(y);
        y += 9;
      }

      if (index % 2 === 1) {
        doc.setFillColor(250, 248, 255);
        doc.rect(margin, y, contentWidth, rowHeight, "F");
      }
      doc.setDrawColor(232, 226, 245);
      doc.line(margin, y + rowHeight, margin + contentWidth, y + rowHeight);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(90, 82, 112);
      doc.text(row.idx, cols.num, y + 5.5);

      doc.setFont("helvetica", "bold");
      doc.setTextColor(40, 34, 53);
      doc.text(titleLines[0] || "", cols.event, y + 5.5);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(115, 107, 138);
      const subText =
        titleLines.length > 1
          ? `${titleLines.slice(1).join(" ")} · ${row.venue}`
          : row.venue;
      doc.text(doc.splitTextToSize(subText, 56)[0] || "", cols.event, y + 10);

      doc.setFontSize(8);
      doc.setTextColor(40, 34, 53);
      doc.text(row.date, cols.date, y + 5.5);

      doc.setFontSize(7.8);
      doc.text(row.timeRange, cols.time, y + 5.5);
      doc.setTextColor(115, 107, 138);
      doc.text(row.hoursText, cols.time, y + 10);

      doc.setFontSize(8);
      doc.setTextColor(40, 34, 53);
      doc.text(doc.splitTextToSize(row.duty, 23)[0] || "", cols.duty, y + 5.5);

      doc.setFont("helvetica", "bold");
      doc.setTextColor(5, 150, 105);
      doc.text(row.payment, cols.pay, y + 5.5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(115, 107, 138);
      doc.text(row.rateNote, cols.pay, y + 10);

      doc.setFontSize(7.8);
      doc.setTextColor(40, 34, 53);
      doc.text(row.status, cols.status, y + 5.5, { align: "right" });

      y += rowHeight;
    });

    // Total Row
    if (y + 14 > pageHeight - 20) {
      doc.addPage();
      y = 16;
    }
    doc.setFillColor(243, 238, 255);
    doc.rect(margin, y + 2, contentWidth, 10, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(40, 34, 53);
    doc.text(
      `Total (${rowsData.length} Events · ${totalHours.toFixed(1)} hrs)`,
      margin + 4,
      y + 8.5
    );
    doc.setTextColor(81, 65, 201);
    doc.text(`Total Earned: ${formatInrText(opts.totalEarned)}`, margin + contentWidth - 4, y + 8.5, {
      align: "right",
    });
    y += 16;
  }

  // Footer
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(140, 132, 160);
  doc.text(
    "EasyEvent · Verified Attendance & Payment Statement · Digitally Generated",
    pageWidth / 2,
    pageHeight - 10,
    { align: "center" }
  );

  doc.save(`EasyEvent-Earnings-Statement-${opts.generatedDateKey}.pdf`);
}
