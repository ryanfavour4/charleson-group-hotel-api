import Booking from "#src/models/booking";
import cron from "node-cron";

export const startBookingLifecycleJob = () => {
    // Runs every hour
    cron.schedule("0 * * * *", async () => {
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
                checkInDate: { $lt: now },
            },
            {
                $set: { status: "no_show" },
            },
        );

        console.log("📑 Booking lifecycle job executed");
    });
};
