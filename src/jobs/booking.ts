import Booking from "#src/models/booking";
import cron from "node-cron";

export const startBookingLifecycleJob = () => {
    // Runs every hour
    cron.schedule("0 * * * *", async () => {
        const twentyFourHoursFromNow = new Date(Date.now() + 86400000);
        const now = new Date();

        // 1️⃣ Expire unpaid bookings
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

        // 2️⃣ Mark no-show
        await Booking.updateMany(
            {
                status: "confirmed",
                checkInDate: { $lt: twentyFourHoursFromNow }, // Add 24 hour to current time to account for processing delay
            },
            {
                $set: { status: "no-show" },
            },
        );

        console.log("📑 Booking lifecycle job executed");
    });
};

export const cancelExpiredHolds = async () => {
    const now = new Date();

    const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    await Booking.updateMany(
        {
            status: "hold",
            createdAt: { $lt: twentyFourHoursAgo },
        },
        {
            status: "cancelled",
        },
    );

    console.log("🫸 Expired hold bookings cancelled");
};
cron.schedule("0 * * * *", cancelExpiredHolds);
