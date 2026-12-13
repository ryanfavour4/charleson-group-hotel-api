import Booking from "#src/models/booking";
import Payment from "#src/models/payment";
import {
    notifyRoomBookingExpiry,
    notifyRoomBookingPreArrivalReminder,
    notifyRoomBookingSameDayReminder,
} from "#src/utils/booking-emails";
import { getWatDayRange, utcToWatYmd } from "#src/utils/wat-date";
import cron from "node-cron";

// =========================
// 1️⃣ Expire unpaid bookings
// =========================
export const expirePendingBookings = async () => {
    const now = new Date();

    const candidates = await Booking.find({
        status: "pending",
        paymentStatus: { $ne: "paid" },
        checkInDate: { $lt: now },
    });

    let expiredCount = 0;

    for (const booking of candidates) {
        // Authoritative verification against Payment model:
        // Do not expire if a successful payment exists
        const hasSuccessfulPayment = await Payment.exists({
            roomBookingId: booking._id,
            status: "successful",
        });

        if (hasSuccessfulPayment) {
            console.log(
                `⚠️ Booking ${booking._id} is 'pending' but has a successful payment. Self-healing to 'confirmed' and 'paid'.`,
            );
            booking.paymentStatus = "paid";
            booking.status = "confirmed";
            await booking.save();
            continue;
        }

        const result = await Booking.updateOne(
            {
                _id: booking._id,
                status: "pending",
                paymentStatus: { $ne: "paid" },
            },
            {
                $set: { status: "expired" },
            },
        );

        if (result.modifiedCount > 0) {
            expiredCount++;
            await notifyRoomBookingExpiry(String(booking._id), "expired");
        }
    }

    console.log(`📌 Pending bookings expired: ${expiredCount}`);
    return expiredCount;
};

// =========================
// 2️⃣ Mark no-show
// =========================
export const markNoShows = async () => {
    const now = new Date();

    const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    await Booking.updateMany(
        {
            status: "confirmed",
            checkInDate: { $lte: twentyFourHoursAgo },
        },
        {
            $set: { status: "no-show" },
        },
    );

    console.log("🚫 No-show bookings updated");
};

// =========================
// 3️⃣ Cancel expired holds
// =========================
export const cancelExpiredHolds = async () => {
    const now = new Date();

    const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    // Only query holds where paymentStatus is NOT 'paid' and older than 24 hours
    const candidates = await Booking.find({
        status: "hold",
        paymentStatus: { $ne: "paid" },
        createdAt: { $lt: twentyFourHoursAgo },
    });

    let cancelledCount = 0;

    for (const booking of candidates) {
        // Authoritative verification against Payment model:
        // Double-check if any successful payment exists in payments collection
        const hasSuccessfulPayment = await Payment.exists({
            roomBookingId: booking._id,
            status: "successful",
        });

        if (hasSuccessfulPayment) {
            // Self-healing: booking was paid! Heal the booking rather than cancelling it
            console.log(
                `⚠️ Booking ${booking._id} has status 'hold' but has a successful payment. Self-healing to 'confirmed' and 'paid'.`,
            );
            booking.paymentStatus = "paid";
            booking.status = "confirmed";
            await booking.save();
            continue;
        }

        // Atomic cancellation guarded by paymentStatus: { $ne: "paid" } and status: "hold"
        const result = await Booking.updateOne(
            {
                _id: booking._id,
                status: "hold",
                paymentStatus: { $ne: "paid" },
            },
            {
                $set: { status: "cancelled" },
            },
        );

        if (result.modifiedCount > 0) {
            cancelledCount++;
            await notifyRoomBookingExpiry(
                String(booking._id),
                "hold_expired",
            );
        }
    }

    console.log(`🫸 Expired holds cancelled: ${cancelledCount}`);
    return cancelledCount;
};

// =========================
// 4️⃣ Send booking reminders
// =========================
export const sendBookingReminders = async (referenceNow: Date = new Date()) => {
    const twentyFourHoursFromNow = new Date(
        referenceNow.getTime() + 24 * 60 * 60 * 1000,
    );

    // Find bookings happening within next 24 hours
    const bookings = await Booking.find({
        status: "confirmed",
        checkInDate: {
            $gte: referenceNow,
            $lte: twentyFourHoursFromNow,
        },
        "reminders.oneDayReminderSent": { $ne: true },
    }).select("_id");

    await Promise.all(
        bookings.map((booking: any) =>
            notifyRoomBookingPreArrivalReminder(booking._id.toString()),
        ),
    );

    console.log("📨 Booking reminders processed");
};

// =========================
// 5️⃣ ACTIVE DAY REMINDER EMAIL
// =========================
export const sendActiveBookingReminders = async (
    referenceNow: Date = new Date(),
) => {
    const watToday = utcToWatYmd(referenceNow);
    const { startUtc, endUtc } = getWatDayRange(watToday);

    const activeBookings = await Booking.find({
        status: "confirmed",
        checkInDate: {
            $gte: startUtc,
            $lt: endUtc,
        },
        "reminders.sameDayReminderSent": { $ne: true },
    }).select("_id");

    await Promise.all(
        activeBookings.map((b: any) =>
            notifyRoomBookingSameDayReminder(b._id.toString()),
        ),
    );

    console.log("📑 Booking lifecycle + reminders executed");
};

// =========================
// START ALL BOOKING JOBS
// =========================
export const startBookingLifecycleJobs = () => {
    cron.schedule("0 * * * *", async () => {
        try {
            await expirePendingBookings();

            await markNoShows();

            await cancelExpiredHolds();

            await sendBookingReminders();

            await sendActiveBookingReminders();

            console.log("📑 Booking lifecycle jobs executed");
        } catch (error) {
            console.error("❌ Booking lifecycle job failed:", error);
        }
    });
};
