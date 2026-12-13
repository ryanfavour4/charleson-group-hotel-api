import fs from "fs";
import path from "path";
import sendMail, { SafeMailResult, sendMailSafely } from "./send-mail";
import { escapeHtml } from "./email-recipients";
import { WAT_TIMEZONE } from "./wat-date";

export function formatWatDate(value?: Date | string | null): string {
    if (!value) return "N/A";
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return "N/A";
    return new Intl.DateTimeFormat("en-NG", {
        timeZone: WAT_TIMEZONE,
        weekday: "short",
        year: "numeric",
        month: "short",
        day: "numeric",
    }).format(date);
}

export function formatWatDateTime(value?: Date | string | null): string {
    if (!value) return "N/A";
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return "N/A";
    return `${new Intl.DateTimeFormat("en-NG", {
        timeZone: WAT_TIMEZONE,
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
    }).format(date)} WAT`;
}

export function formatNgn(amount?: number | null): string {
    const numeric = Number(amount ?? 0);
    return `₦${Number.isFinite(numeric) ? numeric.toLocaleString("en-NG") : "0"}`;
}

function renderTransactionalEmailHtml(params: {
    title: string;
    badge: string;
    greeting: string;
    introHtml: string;
    details: Array<{ label: string; value: string }>;
    closingHtml: string;
}): string {
    const year = new Date().getFullYear();
    const detailRows = params.details
        .filter((item) => item.value !== "")
        .map(
            (item) =>
                `<p style="margin:6px 0;font-size:14px;color:#374151;"><strong>${escapeHtml(item.label)}:</strong> ${escapeHtml(item.value)}</p>`,
        )
        .join("");

    return `<!DOCTYPE html>
<html lang="en" style="margin:0;padding:0">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(params.title)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#d9c8b0;font-family:'Helvetica Neue',Arial,sans-serif;color:#333;">
    <div style="max-width:540px;margin:32px auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 12px rgba(0,0,0,0.08);">
      <div style="text-align:center;padding:14px 20px;background:#783820;">
        <img src="https://res.cloudinary.com/ryanfavour4/image/upload/v1760840868/Vector_gvwium.png" alt="Charleson Luxury Hotel" style="width:40px;" />
      </div>
      <div style="background:#d9c8b0;padding:10px 12px;text-align:center;">
        <h4 style="font-size:16px;margin:0;color:#ffffff;">${escapeHtml(params.badge)}</h4>
      </div>
      <div style="padding:32px 28px;">
        <h1 style="font-size:20px;color:#111827;margin-top:0;">${escapeHtml(params.greeting)}</h1>
        ${params.introHtml}
        ${detailRows ? `<div style="background:#f9fafb;padding:16px;border-radius:8px;margin:18px 0;">${detailRows}</div>` : ""}
        ${params.closingHtml}
      </div>
      <div style="background:#f9fafb;text-align:center;padding:20px;font-size:12px;color:#6b7280;">
        <p style="margin:0;">© ${year} Charleson Luxury Hotel. All rights reserved.</p>
      </div>
    </div>
  </body>
</html>`;
}

export async function sendVerificationEmail(
    to: string,
    name: string,
    link: string,
) {
    const templatePath = path.join(__dirname, "../templates/verify-email.html");
    let html = fs.readFileSync(templatePath, "utf8");

    html = html
        .replace(/{{name}}/g, escapeHtml(name))
        .replace(/{{link}}/g, escapeHtml(link))
        .replace(/{{year}}/g, new Date().getFullYear().toString());

    await sendMail({
        to,
        subject: "Verify your email",
        html,
    });
}

export async function sendForgotPasswordEmail(to: string, code: string) {
    const templatePath = path.join(
        __dirname,
        "../templates/forgot-password-email.html",
    );
    let html = fs.readFileSync(templatePath, "utf8");

    html = html
        .replace(/{{email}}/g, escapeHtml(to))
        .replace(/{{code}}/g, escapeHtml(code))
        .replace(/{{year}}/g, new Date().getFullYear().toString());

    await sendMail({
        to,
        subject: "Forgot Password Reset Code",
        html,
    });
}

export async function sendBookingReminderEmail(
    to: string,
    name: string,
    checkInDate: string,
    roomType: string,
    guests: number,
    entityId?: string,
): Promise<SafeMailResult> {
    const templatePath = path.join(
        __dirname,
        "../templates/booking-reminder.html",
    );

    let html = fs.readFileSync(templatePath, "utf8");

    html = html
        .replace(/{{name}}/g, escapeHtml(name))
        .replace(/{{checkInDate}}/g, escapeHtml(checkInDate))
        .replace(/{{roomType}}/g, escapeHtml(roomType))
        .replace(/{{guests}}/g, escapeHtml(guests.toString()))
        .replace(/{{year}}/g, new Date().getFullYear().toString());

    return await sendMailSafely(
        {
            to,
            subject: "Your stay is coming up ✨",
            html,
        },
        { event: "oneDayReminder", entityId },
    );
}

export async function sendActiveBookingReminderEmail(
    to: string,
    name: string,
    date: string,
    room: string,
    guests: number,
    entityId?: string,
): Promise<SafeMailResult> {
    const templatePath = path.join(
        __dirname,
        "../templates/booking-reminder-today.html",
    );

    let html = fs.readFileSync(templatePath, "utf8");

    html = html
        .replace(/{{name}}/g, escapeHtml(name))
        .replace(/{{date}}/g, escapeHtml(date))
        .replace(/{{room}}/g, escapeHtml(room))
        .replace(/{{guests}}/g, escapeHtml(String(guests)));

    return await sendMailSafely(
        {
            to,
            subject: "Your stay is today ✨",
            html,
        },
        { event: "sameDayReminder", entityId },
    );
}

export async function sendCheckoutSurveyEmail(
    to: string,
    name: string,
    link: string,
    entityId?: string,
): Promise<SafeMailResult> {
    const templatePath = path.join(
        __dirname,
        "../templates/checkout-survey.html",
    );

    let html = fs.readFileSync(templatePath, "utf8");

    html = html
        .replace(/{{name}}/g, escapeHtml(name))
        .replace(/{{link}}/g, escapeHtml(link));

    return await sendMailSafely(
        {
            to,
            subject: "How was your stay? We’d love your feedback ✨",
            html,
        },
        { event: "checkoutSurvey", entityId },
    );
}

export async function sendRoomBookingStatusEmail(params: {
    to: string;
    name: string;
    bookingId: string;
    status: "pending" | "hold" | "confirmed";
    roomTypeName: string;
    checkInDate: Date | string;
    checkOutDate: Date | string;
    totalNights?: number;
    guests?: number;
    amount?: number;
}): Promise<SafeMailResult> {
    const statusCopy = {
        pending: {
            subject: "Reservation Received — Payment Pending",
            badge: "Reservation Pending Payment",
            intro:
                "<p style='font-size:15px;line-height:1.6;color:#4b5563;'>We have received your reservation request at <strong>Charleson Luxury Hotel</strong>. Please note that your booking is currently <strong>pending payment</strong> and is not yet confirmed.</p>",
            closing:
                "<p style='font-size:14px;line-height:1.6;color:#4b5563;'>Complete your payment to confirm your reservation and secure your stay.</p>",
        },
        hold: {
            subject: "Reservation Placed On Hold",
            badge: "Temporary Booking Hold",
            intro:
                "<p style='font-size:15px;line-height:1.6;color:#4b5563;'>Your reservation at <strong>Charleson Luxury Hotel</strong> is currently placed <strong>on hold</strong> awaiting payment. This temporary hold is not yet a confirmed booking and will expire automatically if payment is not completed within 24 hours.</p>",
            closing:
                "<p style='font-size:14px;line-height:1.6;color:#4b5563;'>Please complete payment or contact our concierge team to confirm your stay before the hold expires.</p>",
        },
        confirmed: {
            subject: "Booking Confirmed — Charleson Luxury Hotel",
            badge: "Booking Confirmed",
            intro:
                "<p style='font-size:15px;line-height:1.6;color:#4b5563;'>Great news! Your reservation at <strong>Charleson Luxury Hotel</strong> is now <strong>confirmed</strong>. We look forward to welcoming you.</p>",
            closing:
                "<p style='font-size:14px;line-height:1.6;color:#4b5563;'>If you need any assistance before arrival, our concierge team is available 24/7.</p>",
        },
    }[params.status];

    const html = renderTransactionalEmailHtml({
        title: statusCopy.subject,
        badge: statusCopy.badge,
        greeting: `Hello ${params.name},`,
        introHtml: statusCopy.intro,
        details: [
            { label: "Booking Reference", value: params.bookingId },
            { label: "Status", value: params.status.toUpperCase() },
            { label: "Room Type", value: params.roomTypeName },
            { label: "Check-in", value: formatWatDate(params.checkInDate) },
            { label: "Check-out", value: formatWatDate(params.checkOutDate) },
            {
                label: "Nights",
                value: params.totalNights ? String(params.totalNights) : "",
            },
            {
                label: "Guests",
                value: params.guests ? String(params.guests) : "",
            },
            {
                label: "Total Amount",
                value:
                    params.amount !== undefined ? formatNgn(params.amount) : "",
            },
        ],
        closingHtml: statusCopy.closing,
    });

    return await sendMailSafely(
        {
            to: params.to,
            subject: statusCopy.subject,
            html,
        },
        { event: `roomBooking:${params.status}`, entityId: params.bookingId },
    );
}

export async function sendServiceBookingStatusEmail(params: {
    to: string;
    name: string;
    bookingId: string;
    bookingReference: string;
    serviceName: string;
    status: "pending" | "confirmed";
    bookingDate?: Date | string;
    bookingTime?: string;
    totalAmount?: number;
}): Promise<SafeMailResult> {
    const isConfirmed = params.status === "confirmed";
    const subject = isConfirmed
        ? `Service Booking Confirmed (${params.bookingReference})`
        : `Service Booking Received (${params.bookingReference})`;
    const badge = isConfirmed
        ? "Service Booking Confirmed"
        : "Service Booking Pending";
    const introHtml = isConfirmed
        ? "<p style='font-size:15px;line-height:1.6;color:#4b5563;'>Your service booking at <strong>Charleson Luxury Hotel</strong> has been <strong>confirmed</strong>.</p>"
        : "<p style='font-size:15px;line-height:1.6;color:#4b5563;'>We have received your service booking request at <strong>Charleson Luxury Hotel</strong>. It is currently <strong>pending</strong> staff confirmation.</p>";

    const html = renderTransactionalEmailHtml({
        title: subject,
        badge,
        greeting: `Hello ${params.name},`,
        introHtml,
        details: [
            { label: "Booking Reference", value: params.bookingReference },
            { label: "Service", value: params.serviceName },
            { label: "Status", value: params.status.toUpperCase() },
            {
                label: "Date",
                value: params.bookingDate ? formatWatDate(params.bookingDate) : "",
            },
            { label: "Time", value: params.bookingTime || "" },
            {
                label: "Total Amount",
                value:
                    params.totalAmount !== undefined
                        ? formatNgn(params.totalAmount)
                        : "",
            },
        ],
        closingHtml:
            "<p style='font-size:14px;line-height:1.6;color:#4b5563;'>Thank you for choosing Charleson Luxury Hotel.</p>",
    });

    return await sendMailSafely(
        { to: params.to, subject, html },
        { event: `serviceBooking:${params.status}`, entityId: params.bookingId },
    );
}

export async function sendPaymentReceiptEmail(params: {
    to: string;
    name: string;
    paymentId: string;
    reference: string;
    method: string;
    amount: number;
    paidAt: Date | string;
    description: string;
    bookingReference: string;
}): Promise<SafeMailResult> {
    const subject = `Payment Receipt — ${params.reference}`;
    const html = renderTransactionalEmailHtml({
        title: subject,
        badge: "Payment Receipt",
        greeting: `Hello ${params.name},`,
        introHtml:
            "<p style='font-size:15px;line-height:1.6;color:#4b5563;'>Thank you. We confirm receipt of your payment at <strong>Charleson Luxury Hotel</strong>.</p>",
        details: [
            { label: "Payment Reference", value: params.reference },
            { label: "Booking Reference", value: params.bookingReference },
            { label: "Description", value: params.description },
            { label: "Payment Method", value: params.method.toUpperCase() },
            { label: "Amount Paid", value: formatNgn(params.amount) },
            { label: "Payment Date", value: formatWatDateTime(params.paidAt) },
        ],
        closingHtml:
            "<p style='font-size:14px;line-height:1.6;color:#4b5563;'>Please keep this receipt for your records.</p>",
    });

    return await sendMailSafely(
        { to: params.to, subject, html },
        { event: "paymentReceipt", entityId: params.paymentId },
    );
}

export async function sendCancellationEmail(params: {
    to: string;
    name: string;
    entityId: string;
    bookingKind: "room" | "service";
    reference: string;
    itemName: string;
    checkInDate?: Date | string;
    checkOutDate?: Date | string;
}): Promise<SafeMailResult> {
    const label =
        params.bookingKind === "service" ? "Service Booking" : "Room Reservation";
    const subject = `${label} Cancelled — ${params.reference}`;
    const html = renderTransactionalEmailHtml({
        title: subject,
        badge: `${label} Cancelled`,
        greeting: `Hello ${params.name},`,
        introHtml: `<p style='font-size:15px;line-height:1.6;color:#4b5563;'>Your ${label.toLowerCase()} at <strong>Charleson Luxury Hotel</strong> has been <strong>cancelled</strong>.</p>`,
        details: [
            { label: "Reference", value: params.reference },
            {
                label: params.bookingKind === "service" ? "Service" : "Room Type",
                value: params.itemName,
            },
            { label: "Status", value: "CANCELLED" },
            {
                label: "Check-in",
                value: params.checkInDate ? formatWatDate(params.checkInDate) : "",
            },
            {
                label: "Check-out",
                value: params.checkOutDate ? formatWatDate(params.checkOutDate) : "",
            },
        ],
        closingHtml:
            "<p style='font-size:14px;line-height:1.6;color:#4b5563;'>If you have any questions or wish to rebook, please contact our reservations team.</p>",
    });

    return await sendMailSafely(
        { to: params.to, subject, html },
        { event: `${params.bookingKind}Cancellation`, entityId: params.entityId },
    );
}

export async function sendBookingExpiryEmail(params: {
    to: string;
    name: string;
    bookingId: string;
    expiryKind: "expired" | "hold_expired";
    roomTypeName: string;
    checkInDate: Date | string;
    checkOutDate: Date | string;
}): Promise<SafeMailResult> {
    const isHold = params.expiryKind === "hold_expired";
    const subject = isHold
        ? "Booking Hold Expired — Charleson Luxury Hotel"
        : "Unpaid Reservation Expired — Charleson Luxury Hotel";
    const introHtml = isHold
        ? "<p style='font-size:15px;line-height:1.6;color:#4b5563;'>Your temporary booking hold at <strong>Charleson Luxury Hotel</strong> has expired because payment was not completed within the hold window, and the room has been released.</p>"
        : "<p style='font-size:15px;line-height:1.6;color:#4b5563;'>Your unpaid pending reservation at <strong>Charleson Luxury Hotel</strong> has expired because payment was not received before check-in.</p>";

    const html = renderTransactionalEmailHtml({
        title: subject,
        badge: isHold ? "Booking Hold Expired" : "Reservation Expired",
        greeting: `Hello ${params.name},`,
        introHtml,
        details: [
            { label: "Booking Reference", value: params.bookingId },
            { label: "Room Type", value: params.roomTypeName },
            { label: "Check-in", value: formatWatDate(params.checkInDate) },
            { label: "Check-out", value: formatWatDate(params.checkOutDate) },
            { label: "Status", value: isHold ? "CANCELLED (HOLD EXPIRED)" : "EXPIRED" },
        ],
        closingHtml:
            "<p style='font-size:14px;line-height:1.6;color:#4b5563;'>You are welcome to make a new reservation whenever your travel plans are ready.</p>",
    });

    return await sendMailSafely(
        { to: params.to, subject, html },
        { event: `expiry:${params.expiryKind}`, entityId: params.bookingId },
    );
}

export async function sendRefundConfirmationEmail(params: {
    to: string;
    name: string;
    paymentId: string;
    reference: string;
    bookingReference: string;
    amount: number;
    refundedAt: Date | string;
    description: string;
}): Promise<SafeMailResult> {
    const subject = `Refund Confirmation — ${params.reference}`;
    const html = renderTransactionalEmailHtml({
        title: subject,
        badge: "Refund Processed",
        greeting: `Hello ${params.name},`,
        introHtml:
            "<p style='font-size:15px;line-height:1.6;color:#4b5563;'>Your full payment refund from <strong>Charleson Luxury Hotel</strong> has been processed.</p>",
        details: [
            { label: "Payment Reference", value: params.reference },
            { label: "Booking Reference", value: params.bookingReference },
            { label: "Description", value: params.description },
            { label: "Refunded Amount", value: formatNgn(params.amount) },
            { label: "Refund Date", value: formatWatDateTime(params.refundedAt) },
            { label: "Status", value: "REFUNDED" },
        ],
        closingHtml:
            "<p style='font-size:14px;line-height:1.6;color:#4b5563;'>If you have any questions regarding this refund, please contact our support team.</p>",
    });

    return await sendMailSafely(
        { to: params.to, subject, html },
        { event: "refundConfirmation", entityId: params.paymentId },
    );
}
