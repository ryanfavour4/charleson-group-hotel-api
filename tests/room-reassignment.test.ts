import "dotenv/config";
import dns from "dns";
try {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
} catch {
    // ignore DNS override errors
}

import http from "http";
import mongoose from "mongoose";
import app from "../src/app";
import { getOrCreateDefaultHotel } from "../src/controller/hotel";
import Admin from "../src/models/admin";
import Booking from "../src/models/booking";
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
    console.log("CHARLESTON API — ROOM REASSIGNMENT TEST SUITE");
    console.log("=======================================================\n");

    await mongoose.connect(getEnv("MONGODB_URI"));
    const hotel = await getOrCreateDefaultHotel();

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as any).port;
    const baseUrl = `http://localhost:${port}/api/v1`;

    const ts = Date.now();
    const createdBookingIds: string[] = [];
    const createdRoomIds: string[] = [];
    const createdRoomTypeIds: string[] = [];
    const createdAdminIds: string[] = [];
    let createdUserId: string | null = null;

    try {
        const roomTypeA = await RoomTypes.create({
            name: `Reassign Suite A ${ts}`,
            slug: `reassign-suite-a-${ts}`,
            description: "Suite A for reassignment tests",
            basePrice: 70000,
            maxGuests: 2,
            roomSize: "45 sqm",
            bedType: "King",
            totalRooms: 4,
            unitCount: 4,
            status: "active",
            bookingAvailability: "available",
        });
        const roomTypeB = await RoomTypes.create({
            name: `Reassign Suite B ${ts}`,
            slug: `reassign-suite-b-${ts}`,
            description: "Suite B for cross-type rejection",
            basePrice: 90000,
            maxGuests: 2,
            roomSize: "55 sqm",
            bedType: "King",
            totalRooms: 1,
            unitCount: 1,
            status: "active",
            bookingAvailability: "available",
        });
        createdRoomTypeIds.push(roomTypeA._id.toString(), roomTypeB._id.toString());

        const roomA1 = await Room.create({
            hotelId: hotel._id,
            roomTypeId: roomTypeA._id,
            roomNumber: `RA1-${ts.toString().slice(-4)}`,
            floor: "1",
            status: "active",
            isAvailable: true,
        });
        const roomA2 = await Room.create({
            hotelId: hotel._id,
            roomTypeId: roomTypeA._id,
            roomNumber: `RA2-${ts.toString().slice(-4)}`,
            floor: "1",
            status: "active",
            isAvailable: true,
        });
        const roomA3Dirty = await Room.create({
            hotelId: hotel._id,
            roomTypeId: roomTypeA._id,
            roomNumber: `RA3-${ts.toString().slice(-4)}`,
            floor: "1",
            status: "dirty",
            isAvailable: true,
        });
        const roomA4Maint = await Room.create({
            hotelId: hotel._id,
            roomTypeId: roomTypeA._id,
            roomNumber: `RA4-${ts.toString().slice(-4)}`,
            floor: "1",
            status: "maintenance",
            isAvailable: true,
        });
        const roomA5Unavail = await Room.create({
            hotelId: hotel._id,
            roomTypeId: roomTypeA._id,
            roomNumber: `RA5-${ts.toString().slice(-4)}`,
            floor: "1",
            status: "active",
            isAvailable: false,
        });
        const roomB1 = await Room.create({
            hotelId: hotel._id,
            roomTypeId: roomTypeB._id,
            roomNumber: `RB1-${ts.toString().slice(-4)}`,
            floor: "2",
            status: "active",
            isAvailable: true,
        });
        createdRoomIds.push(
            roomA1._id.toString(),
            roomA2._id.toString(),
            roomA3Dirty._id.toString(),
            roomA4Maint._id.toString(),
            roomA5Unavail._id.toString(),
            roomB1._id.toString(),
        );

        const user = await User.create({
            userId: `RRU${genId(6)}`,
            fullName: "Reassign Guest",
            email: `rr-guest-${ts}@test.local`,
            password: "TestPassword123!",
            emailVerified: true,
            role: "user",
        });
        createdUserId = user._id.toString();

        const staff = await Admin.create({
            userId: `RRS${genId(6)}`,
            fullName: "Reassign Staff",
            email: `rr-staff-${ts}@test.local`,
            password: "TestPassword123!",
            role: "staff",
            status: "active",
        });
        const admin = await Admin.create({
            userId: `RRA${genId(6)}`,
            fullName: "Reassign Admin",
            email: `rr-admin-${ts}@test.local`,
            password: "TestPassword123!",
            role: "admin",
            status: "active",
        });
        createdAdminIds.push(staff._id.toString(), admin._id.toString());

        const userToken = generateToken({ id: createdUserId, role: "user" });
        const staffToken = generateAdminToken({
            id: staff._id.toString(),
            role: "staff",
        });
        const adminToken = generateAdminToken({
            id: admin._id.toString(),
            role: "admin",
        });

        const checkIn = new Date(Date.now() + 86400000);
        const checkOut = new Date(Date.now() + 3 * 86400000);

        const confirmedBooking = await Booking.create({
            hotelId: hotel._id,
            userId: user._id,
            roomTypeId: roomTypeA._id,
            roomId: roomA1._id,
            checkInDate: checkIn,
            checkOutDate: checkOut,
            numberOfGuests: 2,
            totalNights: 2,
            basePrice: 70000,
            pricePerNight: 70000,
            amount: 140000,
            status: "confirmed",
            paymentStatus: "paid",
            bookingType: "automatic",
        });
        createdBookingIds.push(confirmedBooking._id.toString());

        async function callReassign(
            bookingId: string,
            roomId: string,
            token?: string,
        ) {
            const headers: Record<string, string> = {
                "Content-Type": "application/json",
            };
            if (token) headers.Authorization = `Bearer ${token}`;
            const res = await fetch(
                `${baseUrl}/bookings/${bookingId}/reassign-room`,
                {
                    method: "PATCH",
                    headers,
                    body: JSON.stringify({ roomId }),
                },
            );
            const data = (await res.json().catch(() => ({}))) as Record<
                string,
                any
            >;
            return { status: res.status, data };
        }

        // 1. Permissions: unauth & guest user rejected
        const unauthRes = await callReassign(
            confirmedBooking._id.toString(),
            roomA2._id.toString(),
        );
        const guestRes = await callReassign(
            confirmedBooking._id.toString(),
            roomA2._id.toString(),
            userToken,
        );
        record(
            1,
            "Unauthenticated and guest callers rejected",
            unauthRes.status === 401 && guestRes.status === 401,
            `unauth=${unauthRes.status}, guest=${guestRes.status}`,
        );

        // 2. Reject wrong room type, maintenance, and isAvailable=false
        const wrongTypeRes = await callReassign(
            confirmedBooking._id.toString(),
            roomB1._id.toString(),
            adminToken,
        );
        const maintRes = await callReassign(
            confirmedBooking._id.toString(),
            roomA4Maint._id.toString(),
            adminToken,
        );
        const unavailRes = await callReassign(
            confirmedBooking._id.toString(),
            roomA5Unavail._id.toString(),
            adminToken,
        );
        record(
            2,
            "Wrong room type and unavailable rooms rejected",
            wrongTypeRes.status === 400 &&
                maintRes.status === 400 &&
                unavailRes.status === 400,
            `wrongType=${wrongTypeRes.status}, maint=${maintRes.status}, unavail=${unavailRes.status}`,
        );

        // 3. Successful confirmed booking reassignment by staff preserves price/dates/paymentStatus
        const successRes = await callReassign(
            confirmedBooking._id.toString(),
            roomA2._id.toString(),
            staffToken,
        );
        const reloadedConfirmed = await Booking.findById(confirmedBooking._id).lean();
        record(
            3,
            "Staff reassigns confirmed booking & preserves pricing/paymentStatus",
            successRes.status === 200 &&
                reloadedConfirmed?.roomId?.toString() === roomA2._id.toString() &&
                reloadedConfirmed?.amount === 140000 &&
                reloadedConfirmed?.paymentStatus === "paid",
            `status=${successRes.status}, newRoom=${reloadedConfirmed?.roomId}, amount=${reloadedConfirmed?.amount}`,
        );

        // 4. Overlapping booking blocks reassignment
        const secondBooking = await Booking.create({
            hotelId: hotel._id,
            userId: user._id,
            roomTypeId: roomTypeA._id,
            roomId: roomA1._id,
            checkInDate: checkIn,
            checkOutDate: checkOut,
            numberOfGuests: 1,
            totalNights: 2,
            basePrice: 70000,
            pricePerNight: 70000,
            amount: 140000,
            status: "pending",
            paymentStatus: "not-paid",
            bookingType: "automatic",
        });
        createdBookingIds.push(secondBooking._id.toString());

        const overlapRes = await callReassign(
            secondBooking._id.toString(),
            roomA2._id.toString(),
            adminToken,
        );
        record(
            4,
            "Overlapping active booking blocks reassignment",
            overlapRes.status === 400,
            `status=${overlapRes.status}, msg=${overlapRes.data?.message}`,
        );

        // 5. Checked-in booking: rejects dirty target room, allows active, marks original room dirty
        const checkedInBooking = await Booking.create({
            hotelId: hotel._id,
            userId: user._id,
            roomTypeId: roomTypeA._id,
            roomId: roomA1._id,
            checkInDate: new Date(Date.now() + 10 * 86400000),
            checkOutDate: new Date(Date.now() + 12 * 86400000),
            numberOfGuests: 1,
            totalNights: 2,
            basePrice: 70000,
            pricePerNight: 70000,
            amount: 140000,
            status: "checked-in",
            paymentStatus: "paid",
            bookingType: "automatic",
        });
        createdBookingIds.push(checkedInBooking._id.toString());

        const dirtyTargetRes = await callReassign(
            checkedInBooking._id.toString(),
            roomA3Dirty._id.toString(),
            adminToken,
        );
        const checkedInOkRes = await callReassign(
            checkedInBooking._id.toString(),
            roomA2._id.toString(),
            adminToken,
        );
        const oldRoomAfter = await Room.findById(roomA1._id).lean();
        record(
            5,
            "Checked-in booking blocks dirty target, allows active, marks old room dirty",
            dirtyTargetRes.status === 400 &&
                checkedInOkRes.status === 200 &&
                oldRoomAfter?.status === "dirty" &&
                oldRoomAfter?.statusChangedBy === null,
            `dirtyTarget=${dirtyTargetRes.status}, ok=${checkedInOkRes.status}, oldRoomStatus=${oldRoomAfter?.status}, changedBy=${oldRoomAfter?.statusChangedBy}`,
        );

        // 6. Terminal booking statuses rejected
        const cancelledBooking = await Booking.create({
            hotelId: hotel._id,
            userId: user._id,
            roomTypeId: roomTypeA._id,
            roomId: roomA1._id,
            checkInDate: new Date(Date.now() + 20 * 86400000),
            checkOutDate: new Date(Date.now() + 22 * 86400000),
            numberOfGuests: 1,
            totalNights: 2,
            basePrice: 70000,
            pricePerNight: 70000,
            amount: 140000,
            status: "cancelled",
            paymentStatus: "not-paid",
            bookingType: "automatic",
        });
        createdBookingIds.push(cancelledBooking._id.toString());

        const terminalRes = await callReassign(
            cancelledBooking._id.toString(),
            roomA2._id.toString(),
            adminToken,
        );
        record(
            6,
            "Terminal booking statuses rejected",
            terminalRes.status === 400,
            `status=${terminalRes.status}, msg=${terminalRes.data?.message}`,
        );
    } finally {
        if (createdBookingIds.length > 0) {
            await Booking.deleteMany({ _id: { $in: createdBookingIds } });
        }
        if (createdRoomIds.length > 0) {
            await Room.deleteMany({ _id: { $in: createdRoomIds } });
        }
        if (createdRoomTypeIds.length > 0) {
            await RoomTypes.deleteMany({ _id: { $in: createdRoomTypeIds } });
        }
        if (createdAdminIds.length > 0) {
            await Admin.deleteMany({ _id: { $in: createdAdminIds } });
        }
        if (createdUserId) {
            await User.deleteOne({ _id: createdUserId });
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
