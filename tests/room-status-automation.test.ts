import "dotenv/config";
import dns from "dns";
try {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
} catch {
    // ignore
}

import assert from "assert";
import http from "http";
import mongoose from "mongoose";
import app from "../src/app";
import Admin from "../src/models/admin";
import Booking from "../src/models/booking";
import Hotel from "../src/models/hotel";
import Room from "../src/models/room";
import RoomTypes from "../src/models/room-type";
import User from "../src/models/user";
import { expirePendingBookings } from "../src/jobs/booking";
import { getEnv } from "../src/utils/env";
import { generateAdminToken, generateToken } from "../src/utils/jwt";
import genId from "../src/utils/nanoid";
import { setMailTransportForTest } from "../src/utils/send-mail";

interface TestResult {
    name: string;
    passed: boolean;
    details: string;
}

const results: TestResult[] = [];

async function record(name: string, fn: () => void | Promise<void>) {
    try {
        await fn();
        results.push({ name, passed: true, details: "OK" });
        console.log(`✅ PASS: ${name}`);
    } catch (err: any) {
        results.push({
            name,
            passed: false,
            details: err?.message || String(err),
        });
        console.error(`❌ FAIL: ${name} -> ${err?.message || err}`);
    }
}

async function runTests() {
    console.log("\n=======================================================");
    console.log("CHARLESTON LUXURY HOTEL — PHASE 3.2 ROOM STATUS TESTS");
    console.log("=======================================================\n");

    setMailTransportForTest(async () => ({ id: "mock-phase32-msg" }));
    await mongoose.connect(getEnv("MONGODB_URI"));

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as any).port;
    const baseUrl = `http://localhost:${port}/api/v1`;

    const ts = Date.now();
    const createdAdminIds: string[] = [];
    const createdUserIds: string[] = [];
    const createdRoomTypeIds: string[] = [];
    const createdRoomIds: string[] = [];
    const createdBookingIds: string[] = [];

    try {
        const defaultHotel = await Hotel.findOne().sort({ createdAt: 1 });
        if (!defaultHotel) {
            throw new Error("Default hotel not found in DB");
        }

        const staffDoc = await Admin.create({
            fullName: "Phase32 Staff",
            email: `p32-staff-${ts}@charleson.test`,
            userId: genId(),
            password: "Password123!",
            role: "staff",
            status: "active",
            emailVerified: true,
        });
        const adminDoc = await Admin.create({
            fullName: "Phase32 Admin",
            email: `p32-admin-${ts}@charleson.test`,
            userId: genId(),
            password: "Password123!",
            role: "admin",
            status: "active",
            emailVerified: true,
        });
        createdAdminIds.push(staffDoc._id.toString(), adminDoc._id.toString());

        const staffToken = generateAdminToken({ id: staffDoc._id.toString() });
        const adminToken = generateAdminToken({ id: adminDoc._id.toString() });

        const userDoc = await User.create({
            fullName: "Phase32 Guest",
            email: `p32-user-${ts}@charleson.test`,
            userId: genId(),
            password: "Password123!",
            emailVerified: true,
        });
        createdUserIds.push(userDoc._id.toString());
        const userToken = generateToken({ id: userDoc._id.toString() });

        const roomType = await RoomTypes.create({
            name: `Phase32 RoomType ${ts}`,
            description: "Phase 3.2 test room type",
            basePrice: 50000,
            maxGuests: 2,
            totalRooms: 4,
            roomSize: "35 sqm",
            bedType: "Queen",
            breakfastPrice: 0,
            dinnerPrice: 0,
            allInclusivePrice: 0,
            status: "active",
            bookingAvailability: "available",
        });
        createdRoomTypeIds.push(roomType._id.toString());

        const roomA = await Room.create({
            roomNumber: `P32-A-${ts}`,
            roomCode: `P32A-${ts}`,
            floor: "1",
            roomTypeId: roomType._id,
            hotelId: defaultHotel._id,
            status: "active",
            isAvailable: true,
        });
        const roomB = await Room.create({
            roomNumber: `P32-B-${ts}`,
            roomCode: `P32B-${ts}`,
            floor: "1",
            roomTypeId: roomType._id,
            hotelId: defaultHotel._id,
            status: "active",
            isAvailable: true,
        });
        createdRoomIds.push(roomA._id.toString(), roomB._id.toString());

        // Legacy room without statusChangedBy field
        const legacyInsert = await Room.collection.insertOne({
            roomNumber: `P32-LEG-${ts}`,
            roomCode: `P32L-${ts}`,
            floor: "2",
            roomTypeId: roomType._id,
            hotelId: defaultHotel._id,
            status: "active",
            isAvailable: true,
            createdAt: new Date(),
            updatedAt: new Date(),
        });
        const legacyRoomId = legacyInsert.insertedId.toString();
        createdRoomIds.push(legacyRoomId);

        // -----------------------------------------------------
        // 1. Status Tracking Tests (1-5)
        // -----------------------------------------------------
        await record("1. Staff manual status change records staff in statusChangedBy", async () => {
            const resp = await fetch(`${baseUrl}/rooms/update/${roomA._id}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({ status: "dirty" }),
            });
            const body: any = await resp.json();
            assert.strictEqual(resp.status, 200);
            assert.strictEqual(body.room.status, "dirty");
            assert.strictEqual(body.room.statusChangedBy?._id, staffDoc._id.toString());
            assert.strictEqual(body.room.statusChangedBy?.fullName, "Phase32 Staff");
        });

        await record("2. Admin manual status change records admin in statusChangedBy", async () => {
            const resp = await fetch(`${baseUrl}/rooms/update/${roomA._id}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({ status: "active" }),
            });
            const body: any = await resp.json();
            assert.strictEqual(resp.status, 200);
            assert.strictEqual(body.room.status, "active");
            assert.strictEqual(body.room.statusChangedBy?._id, adminDoc._id.toString());
            assert.strictEqual(body.room.statusChangedBy?.fullName, "Phase32 Admin");
        });

        await record("3. Unrelated room updates preserve existing statusChangedBy", async () => {
            const resp = await fetch(`${baseUrl}/rooms/update/${roomA._id}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({
                    status: "active", // unchanged
                    notes: "Updated towels",
                    floor: "3",
                }),
            });
            const body: any = await resp.json();
            assert.strictEqual(resp.status, 200);
            assert.strictEqual(body.room.notes, "Updated towels");
            assert.strictEqual(body.room.statusChangedBy?._id, adminDoc._id.toString());
        });

        await record("4-5. Existing room without statusChangedBy works via GET & PUT", async () => {
            const getResp = await fetch(`${baseUrl}/rooms/${legacyRoomId}`, {
                headers: { Authorization: `Bearer ${staffToken}` },
            });
            const getBody: any = await getResp.json();
            assert.strictEqual(getResp.status, 200);
            assert.strictEqual(getBody.room.status, "active");
            assert.ok(!getBody.room.statusChangedBy);

            const updResp = await fetch(`${baseUrl}/rooms/update/${legacyRoomId}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({ status: "active", notes: "Checked legacy room" }),
            });
            assert.strictEqual(updResp.status, 200);
        });

        // -----------------------------------------------------
        // 2. Checkout Automation Tests (6-10)
        // -----------------------------------------------------
        await record("6-8. Checkout marks assigned room dirty with statusChangedBy=null; repeated checkout rejected", async () => {
            const checkedInBooking = await Booking.create({
                userId: userDoc._id,
                roomTypeId: roomType._id,
                roomId: roomA._id,
                checkInDate: new Date("2028-01-10T00:00:00.000Z"),
                checkOutDate: new Date("2028-01-12T00:00:00.000Z"),
                numberOfGuests: 1,
                bookingType: "manual",
                amount: 100000,
                status: "checked-in",
                paymentStatus: "paid",
            });
            createdBookingIds.push(checkedInBooking._id.toString());

            const resp = await fetch(
                `${baseUrl}/booking/update/${checkedInBooking._id}/status`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${staffToken}`,
                    },
                    body: JSON.stringify({ status: "checked-out" }),
                },
            );
            assert.strictEqual(resp.status, 200);

            const updatedRoomA = await Room.findById(roomA._id).lean();
            assert.strictEqual(updatedRoomA?.status, "dirty");
            assert.strictEqual(updatedRoomA?.statusChangedBy, null);
            assert.strictEqual(updatedRoomA?.isAvailable, true);
            assert.strictEqual(updatedRoomA?.notes, "Updated towels");

            // Room B unaffected
            const untouchedRoomB = await Room.findById(roomB._id).lean();
            assert.strictEqual(untouchedRoomB?.status, "active");

            // Repeated checkout rejected and does not mutate room
            const repeatResp = await fetch(
                `${baseUrl}/booking/update/${checkedInBooking._id}/status`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${staffToken}`,
                    },
                    body: JSON.stringify({ status: "checked-out" }),
                },
            );
            assert.strictEqual(repeatResp.status, 400);
        });

        await record("9. Cancellation and expiry do NOT mark room dirty", async () => {
            await Room.findByIdAndUpdate(roomB._id, {
                $set: { status: "active", statusChangedBy: adminDoc._id },
            });

            const cancelBooking = await Booking.create({
                userId: userDoc._id,
                roomTypeId: roomType._id,
                roomId: roomB._id,
                checkInDate: new Date("2028-02-01T00:00:00.000Z"),
                checkOutDate: new Date("2028-02-02T00:00:00.000Z"),
                numberOfGuests: 1,
                bookingType: "manual",
                amount: 50000,
                status: "pending",
                paymentStatus: "not-paid",
            });
            createdBookingIds.push(cancelBooking._id.toString());

            const cancelResp = await fetch(
                `${baseUrl}/booking/update/${cancelBooking._id}/status`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${adminToken}`,
                    },
                    body: JSON.stringify({ status: "cancelled" }),
                },
            );
            assert.strictEqual(cancelResp.status, 200);

            const expBooking = await Booking.create({
                userId: userDoc._id,
                roomTypeId: roomType._id,
                roomId: roomB._id,
                checkInDate: new Date("2020-01-01T00:00:00.000Z"),
                checkOutDate: new Date("2020-01-02T00:00:00.000Z"),
                numberOfGuests: 1,
                bookingType: "manual",
                amount: 50000,
                status: "pending",
                paymentStatus: "not-paid",
            });
            createdBookingIds.push(expBooking._id.toString());
            await expirePendingBookings();

            const roomBAfter = await Room.findById(roomB._id).lean();
            assert.strictEqual(roomBAfter?.status, "active");
            assert.strictEqual(
                roomBAfter?.statusChangedBy?.toString(),
                adminDoc._id.toString(),
            );
        });

        await record("10. Checkout of booking without valid roomId does not crash or affect other rooms", async () => {
            const noRoomBooking = await Booking.create({
                userId: userDoc._id,
                roomTypeId: roomType._id,
                roomId: new mongoose.Types.ObjectId(), // non-existent room
                checkInDate: new Date("2028-03-01T00:00:00.000Z"),
                checkOutDate: new Date("2028-03-02T00:00:00.000Z"),
                numberOfGuests: 1,
                bookingType: "manual",
                amount: 50000,
                status: "checked-in",
                paymentStatus: "paid",
            });
            createdBookingIds.push(noRoomBooking._id.toString());

            const resp = await fetch(
                `${baseUrl}/booking/update/${noRoomBooking._id}/status`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${staffToken}`,
                    },
                    body: JSON.stringify({ status: "checked-out" }),
                },
            );
            assert.strictEqual(resp.status, 200);

            const roomBAfter = await Room.findById(roomB._id).lean();
            assert.strictEqual(roomBAfter?.status, "active");
        });

        // -----------------------------------------------------
        // 3. Availability & Assignment Tests (11-16)
        // -----------------------------------------------------
        await record("11-13. Dirty rooms stay available for future dates; maintenance & inactive are excluded", async () => {
            // Set roomA = dirty, roomB = maintenance, legacyRoom = inactive
            await Room.findByIdAndUpdate(roomA._id, { $set: { status: "dirty", isAvailable: true } });
            await Room.findByIdAndUpdate(roomB._id, { $set: { status: "maintenance", isAvailable: true } });
            await Room.findByIdAndUpdate(legacyRoomId, { $set: { status: "inactive", isAvailable: true } });

            const availResp = await fetch(
                `${baseUrl}/booking/check-availability?roomTypeId=${roomType._id}&checkInDate=2028-05-10&checkOutDate=2028-05-12`,
            );
            const availBody: any = await availResp.json();
            assert.strictEqual(availResp.status, 200);
            assert.strictEqual(availBody.available, true);
            assert.strictEqual(availBody.count, 1);
            assert.strictEqual(availBody.availableRooms[0]._id, roomA._id.toString());
        });

        await record("14. Automatic booking assigns dirty/active rooms and never assigns maintenance/inactive rooms", async () => {
            // roomA is dirty (eligible), roomB is maintenance, legacyRoom is inactive
            const autoResp = await fetch(`${baseUrl}/booking/create`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${userToken}`,
                },
                body: JSON.stringify({
                    userId: userDoc._id.toString(),
                    roomTypeId: roomType._id.toString(),
                    bookingType: "automatic",
                    checkInDate: "2028-06-10",
                    checkOutDate: "2028-06-12",
                    numberOfGuests: 1,
                    guests: [],
                }),
            });
            const autoBody: any = await autoResp.json();
            assert.strictEqual(autoResp.status, 201, autoBody?.message);
            createdBookingIds.push(autoBody.booking._id);
            assert.strictEqual(autoBody.booking.roomId, roomA._id.toString());

            // Second automatic booking on overlapping dates must fail rather than assign maintenance/inactive rooms
            const autoResp2 = await fetch(`${baseUrl}/booking/create`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${userToken}`,
                },
                body: JSON.stringify({
                    userId: userDoc._id.toString(),
                    roomTypeId: roomType._id.toString(),
                    bookingType: "automatic",
                    checkInDate: "2028-06-10",
                    checkOutDate: "2028-06-12",
                    numberOfGuests: 1,
                    guests: [],
                }),
            });
            assert.strictEqual(autoResp2.status, 400);
        });

        await record("15-16. Manual booking rejects maintenance/inactive rooms and allows non-overlapping dirty rooms", async () => {
            // Maintenance room rejected
            const maintResp = await fetch(`${baseUrl}/booking/create`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({
                    adminId: adminDoc._id.toString(),
                    roomTypeId: roomType._id.toString(),
                    roomId: roomB._id.toString(),
                    bookingType: "manual",
                    checkInDate: "2028-07-01",
                    checkOutDate: "2028-07-03",
                    numberOfGuests: 1,
                    guests: [{ firstName: "M", lastName: "Guest", email: `m-${ts}@charleson.test` }],
                }),
            });
            assert.strictEqual(maintResp.status, 400);

            // Inactive room rejected
            const inactResp = await fetch(`${baseUrl}/booking/create`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({
                    adminId: adminDoc._id.toString(),
                    roomTypeId: roomType._id.toString(),
                    roomId: legacyRoomId,
                    bookingType: "manual",
                    checkInDate: "2028-07-01",
                    checkOutDate: "2028-07-03",
                    numberOfGuests: 1,
                    guests: [{ firstName: "I", lastName: "Guest", email: `i-${ts}@charleson.test` }],
                }),
            });
            assert.strictEqual(inactResp.status, 400);

            // Non-overlapping future manual booking on dirty roomA succeeds
            const dirtyResp = await fetch(`${baseUrl}/booking/create`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({
                    adminId: adminDoc._id.toString(),
                    roomTypeId: roomType._id.toString(),
                    roomId: roomA._id.toString(),
                    bookingType: "manual",
                    checkInDate: "2028-07-10",
                    checkOutDate: "2028-07-12",
                    numberOfGuests: 1,
                    guests: [{ firstName: "D", lastName: "Guest", email: `d-${ts}@charleson.test` }],
                }),
            });
            const dirtyBody: any = await dirtyResp.json();
            assert.strictEqual(dirtyResp.status, 201, dirtyBody?.message);
            createdBookingIds.push(dirtyBody.booking._id);
        });
    } finally {
        setMailTransportForTest(null);

        if (createdBookingIds.length) {
            await Booking.deleteMany({ _id: { $in: createdBookingIds } }).setOptions({
                includeDeleted: true,
            });
        }
        if (createdRoomIds.length) {
            await Room.deleteMany({ _id: { $in: createdRoomIds } });
        }
        if (createdRoomTypeIds.length) {
            await RoomTypes.deleteMany({ _id: { $in: createdRoomTypeIds } });
        }
        if (createdUserIds.length) {
            await User.deleteMany({ _id: { $in: createdUserIds } });
        }
        if (createdAdminIds.length) {
            await Admin.deleteMany({ _id: { $in: createdAdminIds } });
        }

        await new Promise<void>((resolve) => server.close(() => resolve()));
        await mongoose.disconnect();
    }

    const failed = results.filter((r) => !r.passed);
    console.log(
        `\nSummary: ${results.length - failed.length}/${results.length} passed`,
    );
    if (failed.length > 0) {
        process.exit(1);
    }
    process.exit(0);
}

runTests().catch((err) => {
    console.error("Fatal test error:", err);
    process.exit(1);
});
