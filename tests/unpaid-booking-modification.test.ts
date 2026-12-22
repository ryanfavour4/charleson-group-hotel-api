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
import Admin from "../src/models/admin";
import Booking from "../src/models/booking";
import Payment from "../src/models/payment";
import Room from "../src/models/room";
import RoomTypes from "../src/models/room-type";
import User from "../src/models/user";
import { getEnv } from "../src/utils/env";
import { generateAdminToken, generateToken } from "../src/utils/jwt";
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
    console.log("CHARLESTON API — UNPAID BOOKING MODIFICATION SUITE");
    console.log("=======================================================\n");

    const origAxiosPost = axios.post.bind(axios);
    const origAxiosGet = axios.get.bind(axios);
    const flwAmounts = new Map<string, number>();

    (axios as any).post = async (url: string, data: any, config: any) => {
        if (typeof url === "string" && url.includes("api.flutterwave.com/v3/payments")) {
            flwAmounts.set(data.tx_ref, Number(data.amount));
            return {
                data: {
                    status: "success",
                    message: "Hosted Link",
                    data: {
                        id: `flw_${data.tx_ref}`,
                        link: `https://checkout.flutterwave.test/${data.tx_ref}`,
                    },
                },
            };
        }
        return origAxiosPost(url, data, config);
    };

    (axios as any).get = async (url: string, config: any) => {
        if (
            typeof url === "string" &&
            url.includes("api.flutterwave.com/v3/transactions/verify_by_reference")
        ) {
            const txRef = new URL(url).searchParams.get("tx_ref") || "";
            const amount = flwAmounts.get(txRef) ?? 0;
            return {
                data: {
                    status: "success",
                    message: "Verified",
                    data: {
                        status: "successful",
                        amount,
                        currency: "NGN",
                    },
                },
            };
        }
        return origAxiosGet(url, config);
    };

    await mongoose.connect(getEnv("MONGODB_URI"));
    const hotel = await getOrCreateDefaultHotel();

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as any).port;
    const baseUrl = `http://localhost:${port}/api/v1`;

    const ts = Date.now();
    const createdBookingIds: string[] = [];
    const createdPaymentIds: string[] = [];
    const createdRoomIds: string[] = [];
    const createdUserIds: string[] = [];
    const createdAdminIds: string[] = [];
    let createdRoomTypeId: string | null = null;

    try {
        const roomType = await RoomTypes.create({
            name: `Mod Suite ${ts}`,
            slug: `mod-suite-${ts}`,
            description: "Suite for unpaid booking modification tests",
            basePrice: 50000,
            breakfastPrice: 5000,
            dinnerPrice: 8000,
            allInclusivePrice: 12000,
            maxGuests: 2,
            roomSize: "40 sqm",
            bedType: "King",
            totalRooms: 2,
            unitCount: 2,
            status: "active",
            bookingAvailability: "available",
        });
        createdRoomTypeId = roomType._id.toString();

        const room1 = await Room.create({
            hotelId: hotel._id,
            roomTypeId: roomType._id,
            roomNumber: `M1-${ts.toString().slice(-4)}`,
            floor: "1",
            status: "active",
            isAvailable: true,
        });
        const room2 = await Room.create({
            hotelId: hotel._id,
            roomTypeId: roomType._id,
            roomNumber: `M2-${ts.toString().slice(-4)}`,
            floor: "1",
            status: "active",
            isAvailable: true,
        });
        createdRoomIds.push(room1._id.toString(), room2._id.toString());

        const guestA = await User.create({
            userId: `MGA${genId(6)}`,
            fullName: "Mod Guest A",
            email: `mod-a-${ts}@test.local`,
            password: "TestPassword123!",
            emailVerified: true,
            role: "user",
        });
        const guestB = await User.create({
            userId: `MGB${genId(6)}`,
            fullName: "Mod Guest B",
            email: `mod-b-${ts}@test.local`,
            password: "TestPassword123!",
            emailVerified: true,
            role: "user",
        });
        createdUserIds.push(guestA._id.toString(), guestB._id.toString());

        const staff = await Admin.create({
            userId: `MST${genId(6)}`,
            fullName: "Mod Staff",
            email: `mod-staff-${ts}@test.local`,
            password: "TestPassword123!",
            role: "staff",
            status: "active",
        });
        createdAdminIds.push(staff._id.toString());

        const tokenA = generateToken({ id: guestA._id.toString(), role: "user" });
        const tokenB = generateToken({ id: guestB._id.toString(), role: "user" });
        const staffToken = generateAdminToken({
            id: staff._id.toString(),
            role: "staff",
        });

        const day1 = new Date(Date.now() + 2 * 86400000);
        const day2 = new Date(Date.now() + 3 * 86400000);
        const day4 = new Date(Date.now() + 5 * 86400000);
        const day5 = new Date(Date.now() + 6 * 86400000);
        const day6 = new Date(Date.now() + 7 * 86400000);

        const bookingA = await Booking.create({
            hotelId: hotel._id,
            userId: guestA._id,
            roomTypeId: roomType._id,
            roomId: room1._id,
            checkInDate: day1,
            checkOutDate: day2,
            numberOfGuests: 1,
            guests: [],
            totalNights: 1,
            basePrice: 50000,
            pricePerNight: 50000,
            amount: 50000,
            status: "pending",
            paymentStatus: "not-paid",
            bookingType: "automatic",
        });
        createdBookingIds.push(bookingA._id.toString());

        async function patchBooking(
            bookingId: string,
            body: Record<string, unknown>,
            token: string,
        ) {
            const res = await fetch(`${baseUrl}/bookings/${bookingId}`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify(body),
            });
            const data = (await res.json().catch(() => ({}))) as Record<string, any>;
            return { status: res.status, data };
        }

        // 1. Permissions: Guest B blocked (403); invalid dates & over-capacity blocked (400)
        const otherGuestRes = await patchBooking(
            bookingA._id.toString(),
            { breakfast: true },
            tokenB,
        );
        const invalidDatesRes = await patchBooking(
            bookingA._id.toString(),
            { checkInDate: day4.toISOString(), checkOutDate: day2.toISOString() },
            tokenA,
        );
        const overCapRes = await patchBooking(
            bookingA._id.toString(),
            {
                guests: [
                    { firstName: "One", lastName: "Guest" },
                    { firstName: "Two", lastName: "Guest" },
                ],
            },
            tokenA,
        );
        record(
            1,
            "Permissions, invalid dates, and maxGuests capacity enforced",
            otherGuestRes.status === 403 &&
                invalidDatesRes.status === 400 &&
                overCapRes.status === 400,
            `otherGuest=${otherGuestRes.status}, invalidDates=${invalidDatesRes.status}, overCap=${overCapRes.status}`,
        );

        // 2. Owner modifies dates + meal plan + 1 additional guest -> recalculates nights, guests, amount
        // 3 nights * 50,000 + 3 nights * 2 guests * 5,000 (breakfast) = 150,000 + 30,000 = 180,000
        const ownerModRes = await patchBooking(
            bookingA._id.toString(),
            {
                checkInDate: day1.toISOString(),
                checkOutDate: day4.toISOString(),
                breakfast: true,
                guests: [{ firstName: "Jane", lastName: "Doe" }],
            },
            tokenA,
        );
        const reloadedA = await Booking.findById(bookingA._id).lean();
        record(
            2,
            "Owner modification recalculates nights, guests, and amount & retains room",
            ownerModRes.status === 200 &&
                reloadedA?.totalNights === 3 &&
                reloadedA?.numberOfGuests === 2 &&
                reloadedA?.amount === 180000 &&
                reloadedA?.roomId?.toString() === room1._id.toString(),
            `status=${ownerModRes.status}, nights=${reloadedA?.totalNights}, guests=${reloadedA?.numberOfGuests}, amount=${reloadedA?.amount}`,
        );

        // 3. Staff can modify eligible booking (switch to allInclusive)
        // 3 nights * 50,000 + 3 * 2 * 12,000 = 150,000 + 72,000 = 222,000
        const staffModRes = await patchBooking(
            bookingA._id.toString(),
            { allInclusive: true },
            staffToken,
        );
        const reloadedAfterStaff = await Booking.findById(bookingA._id).lean();
        record(
            3,
            "Staff modification updates meal plan and recalculates amount",
            staffModRes.status === 200 && reloadedAfterStaff?.amount === 222000,
            `status=${staffModRes.status}, amount=${reloadedAfterStaff?.amount}`,
        );

        // 4. Room conflict re-allocates to room2; full conflict rejects (400)
        const blocker1 = await Booking.create({
            hotelId: hotel._id,
            userId: guestB._id,
            roomTypeId: roomType._id,
            roomId: room1._id,
            checkInDate: day5,
            checkOutDate: day6,
            numberOfGuests: 1,
            totalNights: 1,
            basePrice: 50000,
            pricePerNight: 50000,
            amount: 50000,
            status: "confirmed",
            paymentStatus: "paid",
            bookingType: "automatic",
        });
        createdBookingIds.push(blocker1._id.toString());

        const switchRoomRes = await patchBooking(
            bookingA._id.toString(),
            { checkInDate: day5.toISOString(), checkOutDate: day6.toISOString() },
            tokenA,
        );
        const reloadedSwitched = await Booking.findById(bookingA._id).lean();

        const blocker2 = await Booking.create({
            hotelId: hotel._id,
            userId: guestB._id,
            roomTypeId: roomType._id,
            roomId: room1._id,
            checkInDate: day1,
            checkOutDate: day2,
            numberOfGuests: 1,
            totalNights: 1,
            basePrice: 50000,
            pricePerNight: 50000,
            amount: 50000,
            status: "confirmed",
            paymentStatus: "paid",
            bookingType: "automatic",
        });
        const blocker3 = await Booking.create({
            hotelId: hotel._id,
            userId: guestB._id,
            roomTypeId: roomType._id,
            roomId: room2._id,
            checkInDate: day1,
            checkOutDate: day2,
            numberOfGuests: 1,
            totalNights: 1,
            basePrice: 50000,
            pricePerNight: 50000,
            amount: 50000,
            status: "confirmed",
            paymentStatus: "paid",
            bookingType: "automatic",
        });
        createdBookingIds.push(blocker2._id.toString(), blocker3._id.toString());

        const noRoomRes = await patchBooking(
            bookingA._id.toString(),
            { checkInDate: day1.toISOString(), checkOutDate: day2.toISOString() },
            tokenA,
        );
        record(
            4,
            "Room availability switches on conflict and rejects when no room is free",
            switchRoomRes.status === 200 &&
                reloadedSwitched?.roomId?.toString() === room2._id.toString() &&
                noRoomRes.status === 400,
            `switchedTo=${reloadedSwitched?.roomId}, noRoomStatus=${noRoomRes.status}`,
        );

        // 5. Payment protection: stale pending payment invalidated, mismatched payment rejected, fresh payment succeeds
        const initOldRes = await fetch(`${baseUrl}/payments/initialize`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${tokenA}`,
            },
            body: JSON.stringify({
                method: "flutterwave",
                roomBookingId: bookingA._id.toString(),
                metadata: {},
            }),
        });
        const initOldData = (await initOldRes.json()) as Record<string, any>;
        const oldPaymentId = initOldData?.data?.paymentId;
        if (oldPaymentId) createdPaymentIds.push(oldPaymentId);

        // Modify booking -> increases nights/amount, invalidates old pending payment
        await patchBooking(
            bookingA._id.toString(),
            {
                checkInDate: day5.toISOString(),
                checkOutDate: new Date(day6.getTime() + 86400000).toISOString(),
                allInclusive: false,
                breakfast: false,
                dinner: false,
                guests: [],
            },
            tokenA,
        );
        const oldPaymentAfterMod = await Payment.findById(oldPaymentId).lean();

        // Also test direct verification mismatch guard if a pending payment has stale amount
        const mismatchedPay = await Payment.create({
            hotelId: hotel._id,
            userId: guestA._id,
            paymentFor: "room-booking",
            roomBookingId: bookingA._id,
            amount: 1000,
            method: "flutterwave",
            reference: `CHARLESON-MISMATCH-${ts}`,
            status: "pending",
        });
        createdPaymentIds.push(mismatchedPay._id.toString());
        flwAmounts.set(mismatchedPay.reference, 1000);

        const mismatchVerifyRes = await fetch(
            `${baseUrl}/payments/verify?reference=${mismatchedPay.reference}`,
            { headers: { Authorization: `Bearer ${tokenA}` } },
        );
        const mismatchVerifyData = (await mismatchVerifyRes.json()) as Record<string, any>;
        const bookingAfterMismatch = await Booking.findById(bookingA._id).lean();

        // Fresh legitimate payment initializes with current booking amount & verifies
        const initNewRes = await fetch(`${baseUrl}/payments/initialize`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${tokenA}`,
            },
            body: JSON.stringify({
                method: "flutterwave",
                roomBookingId: bookingA._id.toString(),
                metadata: {},
            }),
        });
        const initNewData = (await initNewRes.json()) as Record<string, any>;
        const newPaymentId = initNewData?.data?.paymentId;
        if (newPaymentId) createdPaymentIds.push(newPaymentId);
        const newPayDoc = await Payment.findById(newPaymentId).lean();

        const validVerifyRes = await fetch(
            `${baseUrl}/payments/verify?reference=${newPayDoc?.reference}`,
            { headers: { Authorization: `Bearer ${tokenA}` } },
        );
        const validVerifyData = (await validVerifyRes.json()) as Record<string, any>;
        const bookingAfterValidPay = await Booking.findById(bookingA._id).lean();

        record(
            5,
            "Stale pending payments invalidated, mismatched amount blocked, legitimate payment succeeds",
            oldPaymentAfterMod?.status === "cancelled" &&
                mismatchVerifyData?.verified === false &&
                bookingAfterMismatch?.paymentStatus === "not-paid" &&
                validVerifyData?.verified === true &&
                bookingAfterValidPay?.paymentStatus === "paid" &&
                bookingAfterValidPay?.status === "confirmed",
            `oldPay=${oldPaymentAfterMod?.status}, mismatchVerified=${mismatchVerifyData?.verified}, validVerified=${validVerifyData?.verified}, finalStatus=${bookingAfterValidPay?.status}`,
        );

        // 6. Paid/confirmed booking can no longer be modified
        const modConfirmedRes = await patchBooking(
            bookingA._id.toString(),
            { breakfast: true },
            tokenA,
        );
        record(
            6,
            "Paid/confirmed booking rejected from modification",
            modConfirmedRes.status === 400,
            `status=${modConfirmedRes.status}`,
        );
    } finally {
        (axios as any).post = origAxiosPost;
        (axios as any).get = origAxiosGet;

        if (createdPaymentIds.length > 0) {
            await Payment.deleteMany({ _id: { $in: createdPaymentIds } });
        }
        if (createdBookingIds.length > 0) {
            await Booking.deleteMany({ _id: { $in: createdBookingIds } });
        }
        if (createdRoomIds.length > 0) {
            await Room.deleteMany({ _id: { $in: createdRoomIds } });
        }
        if (createdRoomTypeId) {
            await RoomTypes.deleteOne({ _id: createdRoomTypeId });
        }
        if (createdAdminIds.length > 0) {
            await Admin.deleteMany({ _id: { $in: createdAdminIds } });
        }
        if (createdUserIds.length > 0) {
            await User.deleteMany({ _id: { $in: createdUserIds } });
        }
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
