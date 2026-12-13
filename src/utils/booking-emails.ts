import crypto from "crypto";
import Booking from "#src/models/booking";
import Payment from "#src/models/payment";
import ServiceBooking from "#src/models/service-booking";
import { GOOGLE_FORMS_FEEDBACK_URL } from "#src/utils/constants";
import { runIdempotentNotification } from "./email-notifications";
import {
    resolveRoomBookingRecipients,
    resolveServiceBookingRecipients,
} from "./email-recipients";
import {
    formatWatDate,
    sendActiveBookingReminderEmail,
    sendBookingExpiryEmail,
    sendBookingReminderEmail,
    sendCancellationEmail,
    sendCheckoutSurveyEmail,
    sendPaymentReceiptEmail,
    sendRefundConfirmationEmail,
    sendRoomBookingStatusEmail,
    sendServiceBookingStatusEmail,
} from "./mails";
import { SafeMailResult } from "./send-mail";

function noRecipientResult(event: string, entityId: string): SafeMailResult {
    console.warn(`⚠️ Skipping ${event} email for ${entityId}: no valid recipient`);
    return {
        ok: false,
        skipped: true,
        error: "No valid recipient email",
    };
}

function hashRecipientKey(email: string): string {
    return crypto
        .createHash("sha256")
        .update(email.trim().toLowerCase())
        .digest("hex")
        .slice(0, 16);
}

export async function notifyRoomBookingStatus(
    bookingId: string,
    status: "pending" | "hold" | "confirmed",
) {
    const keyMap = {
        pending: "bookingPending",
        hold: "bookingHold",
        confirmed: "bookingConfirmed",
    } as const;

    return runIdempotentNotification({
        model: Booking,
        documentId: bookingId,
        key: keyMap[status],
        send: async () => {
            const booking: any = await Booking.findById(bookingId)
                .populate("userId", "fullName email")
                .populate("roomTypeId", "name")
                .setOptions({ includeDeleted: true });
            if (!booking) {
                return noRecipientResult(`roomBooking:${status}`, bookingId);
            }

            const { forGuest } = resolveRoomBookingRecipients(booking);
            if (!forGuest) {
                return noRecipientResult(`roomBooking:${status}`, bookingId);
            }

            return sendRoomBookingStatusEmail({
                to: forGuest.email,
                name: forGuest.name,
                bookingId: booking._id.toString(),
                status,
                roomTypeName: booking.roomTypeId?.name || "Room Reservation",
                checkInDate: booking.checkInDate,
                checkOutDate: booking.checkOutDate,
                totalNights: booking.totalNights,
                guests: booking.numberOfGuests,
                amount: booking.amount,
            });
        },
    });
}

export async function notifyRoomBookingCancellation(bookingId: string) {
    const booking: any = await Booking.findById(bookingId)
        .populate("userId", "fullName email")
        .populate("roomTypeId", "name")
        .setOptions({ includeDeleted: true });

    if (!booking) {
        return [
            {
                outcome: "skipped_no_recipient" as const,
                ...noRecipientResult("roomCancellation", bookingId),
            },
        ];
    }

    const { forCancellation } = resolveRoomBookingRecipients(booking);
    if (!forCancellation.length) {
        noRecipientResult("roomCancellation", bookingId);
        return [{ outcome: "skipped_no_recipient" as const }];
    }

    return Promise.all(
        forCancellation.map((recipient) =>
            runIdempotentNotification({
                model: Booking,
                documentId: bookingId,
                key: `cancellation_${hashRecipientKey(recipient.email)}`,
                send: () =>
                    sendCancellationEmail({
                        to: recipient.email,
                        name: recipient.name,
                        entityId: booking._id.toString(),
                        bookingKind: "room",
                        reference: booking._id.toString(),
                        itemName: booking.roomTypeId?.name || "Room Reservation",
                        checkInDate: booking.checkInDate,
                        checkOutDate: booking.checkOutDate,
                    }),
            }),
        ),
    );
}

export async function notifyRoomBookingExpiry(
    bookingId: string,
    expiryKind: "expired" | "hold_expired",
) {
    return runIdempotentNotification({
        model: Booking,
        documentId: bookingId,
        key: "expiry",
        send: async () => {
            const booking: any = await Booking.findById(bookingId)
                .populate("userId", "fullName email")
                .populate("roomTypeId", "name")
                .setOptions({ includeDeleted: true });
            if (!booking) {
                return noRecipientResult(`expiry:${expiryKind}`, bookingId);
            }

            // Expiry notifies account holder, falling back to actual guest if none
            const { forPayer } = resolveRoomBookingRecipients(booking);
            if (!forPayer) {
                return noRecipientResult(`expiry:${expiryKind}`, bookingId);
            }

            return sendBookingExpiryEmail({
                to: forPayer.email,
                name: forPayer.name,
                bookingId: booking._id.toString(),
                expiryKind,
                roomTypeName: booking.roomTypeId?.name || "Room Reservation",
                checkInDate: booking.checkInDate,
                checkOutDate: booking.checkOutDate,
            });
        },
    });
}

export async function notifyRoomBookingPreArrivalReminder(bookingId: string) {
    return runIdempotentNotification({
        model: Booking,
        documentId: bookingId,
        key: "oneDayReminder",
        legacySentField: "reminders.oneDayReminderSent",
        extraClaimFilter: { status: "confirmed" },
        send: async () => {
            const booking: any = await Booking.findById(bookingId)
                .populate("userId", "fullName email")
                .populate("roomTypeId", "name");
            if (!booking) {
                return noRecipientResult("oneDayReminder", bookingId);
            }

            const { forGuest } = resolveRoomBookingRecipients(booking);
            if (!forGuest) {
                return noRecipientResult("oneDayReminder", bookingId);
            }

            return sendBookingReminderEmail(
                forGuest.email,
                forGuest.name,
                formatWatDate(booking.checkInDate),
                booking.roomTypeId?.name || "Luxury Room",
                booking.numberOfGuests || 1,
                booking._id.toString(),
            );
        },
    });
}

export async function notifyRoomBookingSameDayReminder(bookingId: string) {
    return runIdempotentNotification({
        model: Booking,
        documentId: bookingId,
        key: "sameDayReminder",
        legacySentField: "reminders.sameDayReminderSent",
        extraClaimFilter: { status: "confirmed" },
        send: async () => {
            const booking: any = await Booking.findById(bookingId)
                .populate("userId", "fullName email")
                .populate("roomTypeId", "name");
            if (!booking) {
                return noRecipientResult("sameDayReminder", bookingId);
            }

            const { forGuest } = resolveRoomBookingRecipients(booking);
            if (!forGuest) {
                return noRecipientResult("sameDayReminder", bookingId);
            }

            return sendActiveBookingReminderEmail(
                forGuest.email,
                forGuest.name,
                formatWatDate(booking.checkInDate),
                booking.roomTypeId?.name || "Luxury Room",
                booking.numberOfGuests || 1,
                booking._id.toString(),
            );
        },
    });
}

export async function notifyRoomBookingCheckoutSurvey(bookingId: string) {
    return runIdempotentNotification({
        model: Booking,
        documentId: bookingId,
        key: "checkoutSurvey",
        legacySentField: "surveySent",
        extraClaimFilter: { status: "checked-out" },
        send: async () => {
            const booking: any = await Booking.findById(bookingId).populate(
                "userId",
                "fullName email",
            );
            if (!booking) {
                return noRecipientResult("checkoutSurvey", bookingId);
            }

            const { forGuest } = resolveRoomBookingRecipients(booking);
            if (!forGuest) {
                return noRecipientResult("checkoutSurvey", bookingId);
            }

            return sendCheckoutSurveyEmail(
                forGuest.email,
                forGuest.name,
                GOOGLE_FORMS_FEEDBACK_URL,
                booking._id.toString(),
            );
        },
    });
}

export async function notifyServiceBookingStatus(
    serviceBookingId: string,
    status: "pending" | "confirmed",
) {
    const key = status === "confirmed" ? "serviceConfirmed" : "servicePending";
    return runIdempotentNotification({
        model: ServiceBooking,
        documentId: serviceBookingId,
        key,
        send: async () => {
            const booking: any = await ServiceBooking.findById(serviceBookingId)
                .populate("service", "name")
                .populate("user", "fullName email")
                .setOptions({ includeDeleted: true });
            if (!booking) {
                return noRecipientResult(`serviceBooking:${status}`, serviceBookingId);
            }

            const { primary } = resolveServiceBookingRecipients(booking);
            if (!primary) {
                return noRecipientResult(`serviceBooking:${status}`, serviceBookingId);
            }

            return sendServiceBookingStatusEmail({
                to: primary.email,
                name: primary.name,
                bookingId: booking._id.toString(),
                bookingReference: booking.bookingReference,
                serviceName: booking.service?.name || "Hotel Service",
                status,
                bookingDate: booking.bookingDate,
                bookingTime: booking.bookingTime,
                totalAmount: booking.totalAmount ?? booking.amount,
            });
        },
    });
}

export async function notifyServiceBookingCancellation(serviceBookingId: string) {
    const booking: any = await ServiceBooking.findById(serviceBookingId)
        .populate("service", "name")
        .populate("user", "fullName email")
        .setOptions({ includeDeleted: true });

    if (!booking) {
        return [
            {
                outcome: "skipped_no_recipient" as const,
                ...noRecipientResult("serviceCancellation", serviceBookingId),
            },
        ];
    }

    const { forCancellation } = resolveServiceBookingRecipients(booking);
    if (!forCancellation.length) {
        noRecipientResult("serviceCancellation", serviceBookingId);
        return [{ outcome: "skipped_no_recipient" as const }];
    }

    return Promise.all(
        forCancellation.map((recipient) =>
            runIdempotentNotification({
                model: ServiceBooking,
                documentId: serviceBookingId,
                key: `cancellation_${hashRecipientKey(recipient.email)}`,
                send: () =>
                    sendCancellationEmail({
                        to: recipient.email,
                        name: recipient.name,
                        entityId: booking._id.toString(),
                        bookingKind: "service",
                        reference: booking.bookingReference,
                        itemName: booking.service?.name || "Hotel Service",
                    }),
            }),
        ),
    );
}

async function resolvePaymentRecipientAndContext(paymentId: string): Promise<{
    payment: any;
    recipient: { email: string; name: string } | null;
    description: string;
    bookingReference: string;
} | null> {
    const payment: any = await Payment.findById(paymentId)
        .populate("userId", "fullName email")
        .populate({
            path: "roomBookingId",
            options: { includeDeleted: true },
            populate: [
                { path: "userId", select: "fullName email" },
                { path: "roomTypeId", select: "name" },
            ],
        })
        .populate({
            path: "serviceBookingId",
            options: { includeDeleted: true },
            populate: [
                { path: "user", select: "fullName email" },
                { path: "service", select: "name" },
            ],
        });

    if (!payment) return null;

    if (payment.roomBookingId) {
        const booking = payment.roomBookingId;
        const { forPayer } = resolveRoomBookingRecipients(booking);
        const fallbackPayer =
            forPayer ||
            (payment.userId?.email
                ? {
                      email: String(payment.userId.email).trim().toLowerCase(),
                      name: payment.userId.fullName || "Valued Guest",
                  }
                : null);

        return {
            payment,
            recipient: fallbackPayer,
            description: booking.roomTypeId?.name
                ? `Room Reservation — ${booking.roomTypeId.name}`
                : "Room Reservation",
            bookingReference: booking._id.toString(),
        };
    }

    if (payment.serviceBookingId) {
        const serviceBooking = payment.serviceBookingId;
        const { primary } = resolveServiceBookingRecipients(serviceBooking);
        const fallbackPayer =
            primary ||
            (payment.userId?.email
                ? {
                      email: String(payment.userId.email).trim().toLowerCase(),
                      name: payment.userId.fullName || "Valued Guest",
                  }
                : null);

        return {
            payment,
            recipient: fallbackPayer,
            description: serviceBooking.service?.name
                ? `Service Booking — ${serviceBooking.service.name}`
                : "Service Booking",
            bookingReference:
                serviceBooking.bookingReference || serviceBooking._id.toString(),
        };
    }

    return null;
}

export async function notifyPaymentReceipt(paymentId: string) {
    return runIdempotentNotification({
        model: Payment,
        documentId: paymentId,
        key: "paymentReceipt",
        extraClaimFilter: { status: "successful" },
        send: async () => {
            const ctx = await resolvePaymentRecipientAndContext(paymentId);
            if (!ctx || !ctx.recipient) {
                return noRecipientResult("paymentReceipt", paymentId);
            }

            return sendPaymentReceiptEmail({
                to: ctx.recipient.email,
                name: ctx.recipient.name,
                paymentId: ctx.payment._id.toString(),
                reference: ctx.payment.reference,
                method: ctx.payment.method,
                amount: Number(ctx.payment.amount || 0),
                paidAt: ctx.payment.paidAt || new Date(),
                description: ctx.description,
                bookingReference: ctx.bookingReference,
            });
        },
    });
}

export async function notifyPaymentRefund(paymentId: string) {
    return runIdempotentNotification({
        model: Payment,
        documentId: paymentId,
        key: "refund",
        extraClaimFilter: { status: "refunded" },
        send: async () => {
            const ctx = await resolvePaymentRecipientAndContext(paymentId);
            if (!ctx || !ctx.recipient) {
                return noRecipientResult("refundConfirmation", paymentId);
            }

            return sendRefundConfirmationEmail({
                to: ctx.recipient.email,
                name: ctx.recipient.name,
                paymentId: ctx.payment._id.toString(),
                reference: ctx.payment.reference,
                bookingReference: ctx.bookingReference,
                amount: Number(ctx.payment.amount || 0),
                refundedAt: ctx.payment.metadata?.refundedAt || new Date(),
                description: ctx.description,
            });
        },
    });
}
