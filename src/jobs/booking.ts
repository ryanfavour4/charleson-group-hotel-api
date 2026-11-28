import Booking from "#src/models/booking";
import Payment from "#src/models/payment";
import {
    sendActiveBookingReminderEmail,
    sendBookingReminderEmail,
} from "#src/utils/mails";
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
        }
    }

    console.log(`🫸 Expired holds cancelled: ${cancelledCount}`);
    return cancelledCount;
};

// =========================
// 4️⃣ Send booking reminders
// =========================
const sendBookingReminders = async () => {
    const now = new Date();

    const twentyFourHoursFromNow = new Date(
        now.getTime() + 24 * 60 * 60 * 1000,
    );

    // Find bookings happening within next 24 hours
    const bookings = await Booking.find({
        status: "confirmed",
        checkInDate: {
            $gte: now,
            $lte: twentyFourHoursFromNow,
        },
        "reminders.oneDayReminderSent": false,
    }).populate("userId");

    await Promise.all(
        bookings.map(async (booking: any) => {
            if (!booking.userId?.email) return;

            await sendBookingReminderEmail(
                booking.userId.email,
                booking.userId.fullName || "Guest",
                new Date(booking.checkInDate).toDateString(),
                booking.roomTypeId.name,
                booking.numberOfGuests,
            );

            booking.reminders.oneDayReminderSent = true;

            await booking.save();

            console.log(`📧 Reminder sent to ${booking.userId.email}`);
        }),
    );

    console.log("📨 Booking reminders processed");
};

// =========================
// 5️⃣ ACTIVE DAY REMINDER EMAIL
// =========================
const sendActiveBookingReminders = async () => {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);

    const activeBookings = await Booking.find({
        status: "confirmed",
        checkInDate: {
            $gte: todayStart,
            $lte: todayEnd,
        },
        "reminders.sameDayReminderSent": false,
    }).populate("userId roomTypeId");

    await Promise.all(
        activeBookings.map(async (b: any) => {
            if (!b.userId?.email) return;

            await sendActiveBookingReminderEmail(
                b.userId.email,
                b.userId.fullName || "Guest",
                new Date(b.checkInDate).toDateString(),
                b.roomTypeId?.name || "Room",
                b.numberOfGuests,
            );

            b.reminders.sameDayReminderSent = true;
            await b.save();
        }),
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
