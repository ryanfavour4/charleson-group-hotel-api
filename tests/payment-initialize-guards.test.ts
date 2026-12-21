import "dotenv/config";
import dns from "dns";
try {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
} catch {
    // ignore DNS override errors
}

import axios from "axios";
import http from "http";
import mongoose from "mongoose";
import app from "../src/app";
import { getOrCreateDefaultHotel } from "../src/controller/hotel";
import Booking from "../src/models/booking";
import Payment from "../src/models/payment";
import Room from "../src/models/room";
import RoomTypes from "../src/models/room-type";
import User from "../src/models/user";
import { getEnv } from "../src/utils/env";
import { generateToken } from "../src/utils/jwt";
import genId from "../src/utils/nanoid";

interface TestResult {
    num: number;
    title: string;
    passed: boolean;
    details: string;
}

const results: TestResult[] = [];
function record(num: number, title: string, passed: boolean, details: string) {
    results.push({ num, title, passed, details });
    console.log(`${passed ? "✅ PASS" : "❌ FAIL"} [Test ${num}] ${title}: ${details}`);
}

async function runTests() {
    console.log("\n=======================================================");
    console.log("CHARLESTON API — PAYMENT INITIALIZE GUARDS TEST SUITE");
    console.log("=======================================================\n");

    const origAxiosPost = axios.post.bind(axios);
    let flwInitCalls = 0;

    // Stub external Flutterwave init HTTP call
    (axios as any).post = async (url: string, data: any, config: any) => {
        if (typeof url === "string" && url.includes("api.flutterwave.com/v3/payments")) {
            flwInitCalls++;
            return {
                data: {
                    status: "success",
                    message: "Hosted Link",
                    data: {
                        id: `flw_tx_${flwInitCalls}`,
                        link: `https://checkout.flutterwave.test/${flwInitCalls}`,
                    },
                },
            };
        }
        return origAxiosPost(url, data, config);
    };

    await mongoose.connect(getEnv("MONGODB_URI"));

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as any).port;
    const baseUrl = `http://localhost:${port}/api/v1`;

    const ts = Date.now();
    const createdBookingIds: string[] = [];
    const createdPaymentIds: string[] = [];
    let createdUserId: string | null = null;
    let createdRoomTypeId: string | null = null;
    let createdRoomId: string | null = null;

    try {
        const roomType = await RoomTypes.create({
            name: `PayGuard Suite ${ts}`,
            slug: `payguard-suite-${ts}`,
            description: "Temp room type for payment init guard tests",
            basePrice: 55000,
            maxGuests: 2,
            roomSize: "40 sqm",
            bedType: "King",
            totalRooms: 1,
            unitCount: 1,
            status: "active",
            bookingAvailability: "available",
        });
        createdRoomTypeId = roomType._id.toString();

        const room = await Room.create({
            roomTypeId: roomType._id,
            roomNumber: `PG-${ts.toString().slice(-4)}`,
            roomCode: `PG${ts.toString().slice(-4)}`,
            floor: "1",
            status: "active",
            isAvailable: true,
        });
        createdRoomId = room._id.toString();

        const user = await User.create({
            userId: `PGU${genId(6)}`,
            fullName: "Payment Guard Guest",
            email: `pg-guest-${ts}@test.local`,
            password: "TestPassword123!",
            emailVerified: true,
            role: "user",
        });
        createdUserId = user._id.toString();
        const token = generateToken({ id: createdUserId, role: "user" });

        async function makeBooking(
            status: "pending" | "hold" | "confirmed" | "cancelled" | "expired",
            paymentStatus: "paid" | "not-paid" | "failed",
        ) {
            const b = await Booking.create({
                userId: user._id,
                roomTypeId: roomType._id,
                roomId: room._id,
                checkInDate: new Date(Date.now() + 86400000),
                checkOutDate: new Date(Date.now() + 2 * 86400000),
                numberOfGuests: 1,
                totalNights: 1,
                basePrice: 55000,
                pricePerNight: 55000,
                amount: 55000,
                status,
                paymentStatus,
                bookingType: "automatic",
            });
            createdBookingIds.push(b._id.toString());
            return b;
        }

        async function callInitialize(roomBookingId: string) {
            const res = await fetch(`${baseUrl}/payments/initialize`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    method: "flutterwave",
                    roomBookingId,
                    metadata: { notes: "guard test" },
                }),
            });
            const data = (await res.json().catch(() => ({}))) as Record<string, any>;
            if (data?.data?.paymentId) {
                createdPaymentIds.push(data.data.paymentId);
            }
            return { status: res.status, data };
        }

        // 1. Already-paid booking rejected
        const paidBooking = await makeBooking("confirmed", "paid");
        const paidRes = await callInitialize(paidBooking._id.toString());
        record(
            1,
            "Already-paid booking rejected",
            paidRes.status === 400 && flwInitCalls === 0,
            `status=${paidRes.status}, message=${paidRes.data?.message}`,
        );

        // 2. Cancelled booking rejected
        const cancelledBooking = await makeBooking("cancelled", "not-paid");
        const cancelledRes = await callInitialize(cancelledBooking._id.toString());
        record(
            2,
            "Cancelled booking rejected",
            cancelledRes.status === 400 && flwInitCalls === 0,
            `status=${cancelledRes.status}, message=${cancelledRes.data?.message}`,
        );

        // 3. Expired booking rejected
        const expiredBooking = await makeBooking("expired", "not-paid");
        const expiredRes = await callInitialize(expiredBooking._id.toString());
        record(
            3,
            "Expired booking rejected",
            expiredRes.status === 400 && flwInitCalls === 0,
            `status=${expiredRes.status}, message=${expiredRes.data?.message}`,
        );

        // 4. Booking with existing successful Payment record (even if paymentStatus wasn't synced) rejected
        const hotel = await getOrCreateDefaultHotel();
        const staleStatusBooking = await makeBooking("pending", "not-paid");
        const existingSuccessPay = await Payment.create({
            hotelId: hotel._id,
            userId: user._id,
            paymentFor: "room-booking",
            roomBookingId: staleStatusBooking._id,
            amount: 55000,
            method: "flutterwave",
            reference: `CHARLESON-STALE-${ts}`,
            status: "successful",
            paidAt: new Date(),
        });
        createdPaymentIds.push(existingSuccessPay._id.toString());
        const staleRes = await callInitialize(staleStatusBooking._id.toString());
        record(
            4,
            "Booking with existing successful payment rejected",
            staleRes.status === 400 && flwInitCalls === 0,
            `status=${staleRes.status}, message=${staleRes.data?.message}`,
        );

        // 5. Eligible unpaid pending & hold bookings succeed (including payment retry)
        const pendingBooking = await makeBooking("pending", "failed");
        const pendingRes = await callInitialize(pendingBooking._id.toString());
        const holdBooking = await makeBooking("hold", "not-paid");
        const holdRes = await callInitialize(holdBooking._id.toString());
        record(
            5,
            "Eligible unpaid pending/hold bookings allow payment initialisation",
            pendingRes.status === 200 &&
                Boolean(pendingRes.data?.data?.link) &&
                holdRes.status === 200 &&
                Boolean(holdRes.data?.data?.link) &&
                flwInitCalls === 2,
            `pending=${pendingRes.status}, hold=${holdRes.status}, flwCalls=${flwInitCalls}`,
        );
    } finally {
        (axios as any).post = origAxiosPost;
        if (createdPaymentIds.length > 0) {
            await Payment.deleteMany({ _id: { $in: createdPaymentIds } });
        }
        if (createdBookingIds.length > 0) {
            await Booking.deleteMany({ _id: { $in: createdBookingIds } });
        }
        if (createdRoomId) await Room.deleteOne({ _id: createdRoomId });
        if (createdRoomTypeId) await RoomTypes.deleteOne({ _id: createdRoomTypeId });
        if (createdUserId) await User.deleteOne({ _id: createdUserId });
        server.close();
        await mongoose.disconnect();
    }

    const failed = results.filter((r) => !r.passed);
    console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
    process.exit(failed.length > 0 ? 1 : 0);
}

runTests().catch((err) => {
    console.error("Test runner error:", err);
    process.exit(1);
});
