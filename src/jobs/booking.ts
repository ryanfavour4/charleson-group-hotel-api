import Booking from "#src/models/booking";
import {
    sendActiveBookingReminderEmail,
    sendBookingReminderEmail,
} from "#src/utils/mails";
import cron from "node-cron";

// =========================
// 1️⃣ Expire unpaid bookings
// =========================
const expirePendingBookings = async () => {
    const now = new Date();

    await Booking.updateMany(
        {
            status: "pending",
            paymentStatus: "not-paid",
            checkInDate: { $lt: now },
        },
        {
            $set: { status: "expired" },
        },
    );

    console.log("📌 Pending bookings expired");
};

// =========================
// 2️⃣ Mark no-show
// =========================
const markNoShows = async () => {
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
const cancelExpiredHolds = async () => {
    const now = new Date();

    const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    await Booking.updateMany(
        {
            status: "hold",
            createdAt: { $lt: twentyFourHoursAgo },
        },
        {
            $set: { status: "cancelled" },
        },
    );

    console.log("🫸 Expired holds cancelled");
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
