import "dotenv/config";
import dns from "dns";
try {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
} catch (e) {}

import http from "http";
import mongoose, { Types } from "mongoose";
import app from "../src/app";
import Admin from "../src/models/admin";
import Booking from "../src/models/booking";
import Payment from "../src/models/payment";
import RoomTypes from "../src/models/room-type";
import Room from "../src/models/room";
import { generateAdminToken } from "../src/utils/jwt";
import genId from "../src/utils/nanoid";
import { getEnv } from "../src/utils/env";
import { cancelExpiredHolds } from "../src/jobs/booking";

interface TestResult {
    testNumber: number;
    title: string;
    passed: boolean;
    details: string;
}

const results: TestResult[] = [];

function recordResult(testNumber: number, title: string, passed: boolean, details: string) {
    results.push({ testNumber, title, passed, details });
    const statusIcon = passed ? "✅ PASS" : "❌ FAIL";
    console.log(`${statusIcon} [Test ${testNumber}] ${title}: ${details}`);
}

async function runTests() {
    console.log("\n=======================================================");
    console.log("CHARLESTON LUXURY HOTEL — BOOKING & PAYMENT SYNC TESTS");
    console.log("=======================================================\n");

    console.log("Connecting to MongoDB Atlas...");
    await mongoose.connect(getEnv("MONGODB_URI"));
    console.log("Connected to MongoDB successfully.\n");

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address() as any;
    const port = address.port;
    const baseUrl = `http://localhost:${port}/api/v1`;
    console.log(`Ephemeral test server listening on http://localhost:${port}\n`);

    const timestamp = Date.now();
    const testStaffEmail = `test-staff-sync-${timestamp}@charleson.test`;
    const testAdminEmail = `test-admin-sync-${timestamp}@charleson.test`;

    let staffDoc: any;
    let adminDoc: any;
    let staffToken: string;
    let adminToken: string;

    let testRoomType: any;
    let testRoom: any;
    const createdBookingIds: string[] = [];
    const createdPaymentIds: string[] = [];

    try {
        // 1. Create test admin & staff
        staffDoc = await Admin.create({
            fullName: "Sync Test Staff",
            email: testStaffEmail,
            userId: genId(),
            password: "Password123!",
            role: "staff",
            status: "active",
            emailVerified: true,
        });

        adminDoc = await Admin.create({
            fullName: "Sync Test Admin",
            email: testAdminEmail,
            userId: genId(),
            password: "Password123!",
            role: "admin",
            status: "active",
            emailVerified: true,
        });

        staffToken = generateAdminToken({
            id: staffDoc._id,
            email: staffDoc.email,
            fullName: staffDoc.fullName,
            role: staffDoc.role,
            userId: staffDoc.userId,
        });

        adminToken = generateAdminToken({
            id: adminDoc._id,
            email: adminDoc.email,
            fullName: adminDoc.fullName,
            role: adminDoc.role,
            userId: adminDoc.userId,
        });

        // 2. Create test room type and room
        testRoomType = await RoomTypes.create({
            name: `Sync Test Suite ${timestamp}`,
            slug: `sync-test-suite-${timestamp}`,
            bedType: "Queen Sized Bed",
            roomSize: "50 sqm",
            totalRooms: 1,
            maxGuests: 2,
            basePrice: 60000,
            status: "active",
        });

        testRoom = await Room.create({
            roomNumber: `S-${timestamp.toString().slice(-4)}`,
            roomTypeId: testRoomType._id,
            isAvailable: true,
            status: "active",
        });

        // Helper to create test booking
        const createTestBooking = async (status: any = "pending", paymentStatus: any = "not-paid", createdAt?: Date) => {
            const booking = await Booking.create({
                adminId: staffDoc._id,
                roomTypeId: testRoomType._id,
                roomId: testRoom._id,
                checkInDate: new Date(Date.now() + 86400000),
                checkOutDate: new Date(Date.now() + 86400000 * 3),
                totalNights: 2,
                numberOfGuests: 2,
                amount: 120000,
                pricePerNight: 60000,
                bookingType: "manual",
                status,
                paymentStatus,
                guests: [{ firstName: "John", lastName: "Doe", email: "john@example.com" }],
            });

            if (createdAt) {
                await Booking.collection.updateOne({ _id: booking._id }, { $set: { createdAt } });
            }

            createdBookingIds.push(booking._id.toString());
            return booking;
        };

        // -------------------------------------------------------------
        // TEST 1: Pending booking can be confirmed through an authorised administrative action
        // -------------------------------------------------------------
        {
            const booking = await createTestBooking("pending", "not-paid");
            const res = await fetch(`${baseUrl}/booking/update/${booking._id}/status`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({ status: "confirmed" }),
            });
            const data: any = await res.json();
            const dbBooking = await Booking.findById(booking._id).lean();

            const passed =
                res.status === 200 &&
                dbBooking?.status === "confirmed" &&
                dbBooking?.paymentStatus === "not-paid";

            recordResult(
                1,
                "Pending booking can be confirmed through an authorised administrative action",
                passed,
                `HTTP: ${res.status}, Status in DB: "${dbBooking?.status}" (Expected "confirmed"), paymentStatus: "${dbBooking?.paymentStatus}"`
            );
        }

        // -------------------------------------------------------------
        // TEST 2: Invalid booking transitions are rejected
        // -------------------------------------------------------------
        {
            const pendingBooking = await createTestBooking("pending", "not-paid");
            const res1 = await fetch(`${baseUrl}/booking/update/${pendingBooking._id}/status`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({ status: "checked-out" }), // Invalid: pending -> checked-out
            });

            const cancelledBooking = await createTestBooking("cancelled", "not-paid");
            const res2 = await fetch(`${baseUrl}/booking/update/${cancelledBooking._id}/status`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({ status: "confirmed" }), // Invalid: cancelled -> confirmed
            });

            const dbPending = await Booking.findById(pendingBooking._id).lean();
            const dbCancelled = await Booking.findById(cancelledBooking._id).lean();

            const passed =
                res1.status === 400 &&
                res2.status === 400 &&
                dbPending?.status === "pending" &&
                dbCancelled?.status === "cancelled";

            recordResult(
                2,
                "Invalid booking transitions are rejected",
                passed,
                `pending -> checked-out: HTTP ${res1.status} (400), cancelled -> confirmed: HTTP ${res2.status} (400), DB statuses untouched`
            );
        }

        // -------------------------------------------------------------
        // TEST 3: Legitimate check-in transitions work
        // -------------------------------------------------------------
        {
            // 3A: confirmed -> checked-in
            const confirmedBooking = await createTestBooking("confirmed", "not-paid");
            const resCheckin = await fetch(`${baseUrl}/booking/update/${confirmedBooking._id}/status`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({ status: "checked-in" }),
            });

            // 3B: checked-in -> checked-out
            const resCheckout = await fetch(`${baseUrl}/booking/update/${confirmedBooking._id}/status`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({ status: "checked-out" }),
            });

            // 3C: pending -> checked-in (direct walk-in)
            const walkInBooking = await createTestBooking("pending", "paid");
            const resDirectCheckin = await fetch(`${baseUrl}/booking/update/${walkInBooking._id}/status`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({ status: "checked-in" }),
            });

            const dbConfirmed = await Booking.findById(confirmedBooking._id).lean();
            const dbWalkIn = await Booking.findById(walkInBooking._id).lean();

            const passed =
                resCheckin.status === 200 &&
                resCheckout.status === 200 &&
                resDirectCheckin.status === 200 &&
                dbConfirmed?.status === "checked-out" &&
                dbWalkIn?.status === "checked-in";

            recordResult(
                3,
                "Legitimate check-in transitions work",
                passed,
                `confirmed -> checked-in: HTTP ${resCheckin.status}, checked-in -> checked-out: HTTP ${resCheckout.status}, pending -> checked-in: HTTP ${resDirectCheckin.status}`
            );
        }

        // -------------------------------------------------------------
        // TEST 4: Cash payment successfully updates payment status
        // -------------------------------------------------------------
        {
            const booking = await createTestBooking("confirmed", "not-paid");
            const res = await fetch(`${baseUrl}/payment/create`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({
                    amount: 120000,
                    method: "cash",
                    paymentFor: "room-booking",
                    roomBookingId: booking._id.toString(),
                }),
            });
            const data: any = await res.json();
            if (data?.data?._id) createdPaymentIds.push(data.data._id);

            const dbBooking = await Booking.findById(booking._id).lean();
            const paymentDoc = await Payment.findOne({ roomBookingId: booking._id }).lean();

            const passed =
                res.status === 201 &&
                dbBooking?.paymentStatus === "paid" &&
                dbBooking?.status === "confirmed" &&
                paymentDoc?.status === "successful" &&
                paymentDoc?.method === "cash";

            recordResult(
                4,
                "Cash payment successfully updates payment status",
                passed,
                `HTTP: ${res.status}, Payment status in DB: "${dbBooking?.paymentStatus}", Payment doc status: "${paymentDoc?.status}"`
            );
        }

        // -------------------------------------------------------------
        // TEST 5: Cash payment on a hold booking results in the correct confirmed booking state
        // -------------------------------------------------------------
        {
            const holdBooking = await createTestBooking("hold", "not-paid");
            const res = await fetch(`${baseUrl}/payment/create`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({
                    amount: 120000,
                    method: "cash",
                    paymentFor: "room-booking",
                    roomBookingId: holdBooking._id.toString(),
                }),
            });
            const data: any = await res.json();
            if (data?.data?._id) createdPaymentIds.push(data.data._id);

            const dbBooking = await Booking.findById(holdBooking._id).lean();

            const passed =
                res.status === 201 &&
                dbBooking?.status === "confirmed" &&
                dbBooking?.paymentStatus === "paid" &&
                dbBooking?.amount === 120000 &&
                dbBooking?.roomId?.toString() === testRoom._id.toString();

            recordResult(
                5,
                "Cash payment on a hold booking results in the correct confirmed booking state",
                passed,
                `HTTP: ${res.status}, Booking status: "${dbBooking?.status}" (Expected "confirmed"), paymentStatus: "${dbBooking?.paymentStatus}", room allocation intact`
            );
        }

        // -------------------------------------------------------------
        // TEST 6: Failed payment recording does not confirm the booking
        // -------------------------------------------------------------
        {
            const holdBooking = await createTestBooking("hold", "not-paid");
            const res = await fetch(`${baseUrl}/payment/create`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({
                    amount: -500, // Invalid negative amount
                    method: "cash",
                    paymentFor: "room-booking",
                    roomBookingId: holdBooking._id.toString(),
                }),
            });
            const data: any = await res.json();

            const dbBooking = await Booking.findById(holdBooking._id).lean();
            const paymentCount = await Payment.countDocuments({ roomBookingId: holdBooking._id });

            const passed =
                res.status === 400 &&
                dbBooking?.status === "hold" &&
                dbBooking?.paymentStatus === "not-paid" &&
                paymentCount === 0;

            recordResult(
                6,
                "Failed payment recording does not confirm the booking",
                passed,
                `HTTP: ${res.status} (Expected 400), Status in DB: "${dbBooking?.status}" (remains "hold"), paymentStatus: "${dbBooking?.paymentStatus}", Payments created: ${paymentCount}`
            );
        }

        // -------------------------------------------------------------
        // TEST 7: Duplicate payment requests do not create duplicate successful payments
        // -------------------------------------------------------------
        {
            // First payment succeeds
            const booking = await createTestBooking("hold", "not-paid");
            const res1 = await fetch(`${baseUrl}/payment/create`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({
                    amount: 120000,
                    method: "cash",
                    paymentFor: "room-booking",
                    roomBookingId: booking._id.toString(),
                }),
            });
            const data1: any = await res1.json();
            if (data1?.data?._id) createdPaymentIds.push(data1.data._id);

            // Second payment request for same booking must be rejected
            const res2 = await fetch(`${baseUrl}/payment/create`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({
                    amount: 120000,
                    method: "cash",
                    paymentFor: "room-booking",
                    roomBookingId: booking._id.toString(),
                }),
            });

            const paymentCount = await Payment.countDocuments({
                roomBookingId: booking._id,
                status: "successful",
            });

            const passed = res1.status === 201 && res2.status === 400 && paymentCount === 1;

            recordResult(
                7,
                "Duplicate payment requests do not create duplicate successful payments",
                passed,
                `First Payment: HTTP ${res1.status}, Duplicate Payment: HTTP ${res2.status} (400), Total Successful Payments in DB: ${paymentCount} (Expected 1)`
            );
        }

        // -------------------------------------------------------------
        // TEST 8: Paid bookings are excluded from automatic hold expiry
        // -------------------------------------------------------------
        {
            const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
            const paidHoldBooking = await createTestBooking("hold", "paid", twoDaysAgo);

            // Execute hold-expiry job
            await cancelExpiredHolds();

            const dbBooking = await Booking.findById(paidHoldBooking._id).lean();
            const passed = dbBooking?.status !== "cancelled";

            recordResult(
                8,
                "Paid bookings are excluded from automatic hold expiry",
                passed,
                `Booking created 48h ago with paymentStatus: "paid" — Status after job execution: "${dbBooking?.status}" (NOT cancelled)`
            );
        }

        // -------------------------------------------------------------
        // TEST 9: Unpaid expired holds are still automatically cancelled
        // -------------------------------------------------------------
        {
            const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
            const unpaidHoldBooking = await createTestBooking("hold", "not-paid", twoDaysAgo);

            // Execute hold-expiry job
            await cancelExpiredHolds();

            const dbBooking = await Booking.findById(unpaidHoldBooking._id).lean();
            const passed = dbBooking?.status === "cancelled";

            recordResult(
                9,
                "Unpaid expired holds are still automatically cancelled",
                passed,
                `Booking created 48h ago with paymentStatus: "not-paid" — Status after job execution: "${dbBooking?.status}" (Expected "cancelled")`
            );
        }

        // -------------------------------------------------------------
        // TEST 10: Payment recording and expiry race: Expiry wins, payment rejected
        // -------------------------------------------------------------
        {
            const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
            const concurrentBooking = await createTestBooking("hold", "not-paid", twoDaysAgo);

            // Fire payment recording and cancelExpiredHolds concurrently
            const [paymentRes] = await Promise.all([
                fetch(`${baseUrl}/payment/create`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${staffToken}`,
                    },
                    body: JSON.stringify({
                        amount: 120000,
                        method: "cash",
                        paymentFor: "room-booking",
                        roomBookingId: concurrentBooking._id.toString(),
                    }),
                }),
                cancelExpiredHolds(),
            ]);

            const paymentData: any = await paymentRes.json();
            if (paymentData?.data?._id) createdPaymentIds.push(paymentData.data._id);

            const dbBooking = await Booking.findById(concurrentBooking._id).lean();

            // When expiry executes first, payment must be rejected (400) and booking cancelled
            const passed =
                paymentRes.status === 400 &&
                dbBooking?.status === "cancelled" &&
                dbBooking?.paymentStatus === "not-paid";

            recordResult(
                10,
                "Payment recording and expiry concurrency: Expiry wins race and payment is rejected",
                passed,
                `Payment HTTP: ${paymentRes.status} (Expected 400), Final DB Status: "${dbBooking?.status}" (Expected "cancelled"), Final paymentStatus: "${dbBooking?.paymentStatus}"`
            );
        }

        // -------------------------------------------------------------
        // TEST 11: Payment recording and expiry: Cash payment successfully commits, expiry job cannot cancel paid reservation
        // -------------------------------------------------------------
        {
            const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
            const paidHoldBooking = await createTestBooking("hold", "not-paid", twoDaysAgo);

            // Record cash payment
            const paymentRes = await fetch(`${baseUrl}/payment/create`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({
                    amount: 120000,
                    method: "cash",
                    paymentFor: "room-booking",
                    roomBookingId: paidHoldBooking._id.toString(),
                }),
            });
            const paymentData: any = await paymentRes.json();
            if (paymentData?.data?._id) createdPaymentIds.push(paymentData.data._id);

            // Now run the hold-expiry background job
            await cancelExpiredHolds();

            // Fetch authoritative database states
            const dbBooking = await Booking.findById(paidHoldBooking._id).lean();
            const paymentDoc = await Payment.findOne({ roomBookingId: paidHoldBooking._id }).lean();

            const passed =
                paymentRes.status === 201 &&
                paymentDoc !== null &&
                paymentDoc?.status === "successful" &&
                dbBooking?.paymentStatus === "paid" &&
                dbBooking?.status === "confirmed" &&
                dbBooking?.status !== "cancelled" &&
                dbBooking?.roomId?.toString() === testRoom._id.toString() &&
                dbBooking?.amount === 120000;

            recordResult(
                11,
                "Payment commits before/during expiry: Expiry job cannot cancel a successfully paid reservation",
                passed,
                `Payment HTTP: ${paymentRes.status}, Payment status: "${paymentDoc?.status}", Booking status: "${dbBooking?.status}" (NOT cancelled), paymentStatus: "${dbBooking?.paymentStatus}", Room: "${dbBooking?.roomId}" (intact)`
            );
        }

        // -------------------------------------------------------------
        // TEST 12: Booking and payment statuses remain independent
        // -------------------------------------------------------------
        {
            // 12A: Confirmed with not-paid
            const bookingA = await createTestBooking("pending", "not-paid");
            await fetch(`${baseUrl}/booking/update/${bookingA._id}/status`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({ status: "confirmed" }),
            });
            const dbA = await Booking.findById(bookingA._id).lean();

            // 12B: Cancelled with paid (does NOT auto-refund without explicit finance action)
            const bookingB = await createTestBooking("confirmed", "paid");
            await fetch(`${baseUrl}/booking/update/${bookingB._id}/status`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({ status: "cancelled" }),
            });
            const dbB = await Booking.findById(bookingB._id).lean();

            const passed =
                dbA?.status === "confirmed" &&
                dbA?.paymentStatus === "not-paid" &&
                dbB?.status === "cancelled" &&
                dbB?.paymentStatus === "paid";

            recordResult(
                12,
                "Booking and payment statuses remain independent",
                passed,
                `Booking A: status "${dbA?.status}", paymentStatus "${dbA?.paymentStatus}" | Booking B: status "${dbB?.status}", paymentStatus "${dbB?.paymentStatus}" (not auto-refunded)`
            );
        }

        // -------------------------------------------------------------
        // TEST 13: Existing booking and payment functionality continues to work
        // -------------------------------------------------------------
        {
            const testBooking = await createTestBooking("confirmed", "paid");

            // 13A: Fetch all bookings
            const allRes = await fetch(`${baseUrl}/booking/all?page=1&limit=10`, {
                headers: { Authorization: `Bearer ${staffToken}` },
            });
            const allData: any = await allRes.json();

            // 13B: Fetch booking by ID
            const byIdRes = await fetch(`${baseUrl}/booking/${testBooking._id}`, {
                headers: { Authorization: `Bearer ${staffToken}` },
            });
            const byIdData: any = await byIdRes.json();

            const bookingList = allData?.bookings || allData?.data;
            const singleBooking = byIdData?.booking || byIdData?.data;

            const passed =
                allRes.status === 200 &&
                Array.isArray(bookingList) &&
                byIdRes.status === 200 &&
                singleBooking?._id?.toString() === testBooking._id.toString();

            recordResult(
                13,
                "Existing booking and payment functionality continues to work",
                passed,
                `GET /booking/all: HTTP ${allRes.status} (records: ${bookingList?.length}), GET /booking/:id: HTTP ${byIdRes.status}`
            );
        }

    } finally {
        console.log("\nCleaning up test fixtures from database...");

        try {
            if (createdPaymentIds.length > 0) {
                await Payment.deleteMany({ _id: { $in: createdPaymentIds } });
            }

            if (createdBookingIds.length > 0) {
                await Booking.deleteMany({ _id: { $in: createdBookingIds } });
            }

            if (testRoom?._id) {
                await Room.deleteOne({ _id: testRoom._id });
            }

            if (testRoomType?._id) {
                await RoomTypes.deleteOne({ _id: testRoomType._id });
            }

            await Admin.deleteMany({
                email: { $in: [testStaffEmail, testAdminEmail] },
            });

            console.log("Database fixtures cleaned up successfully.");
        } catch (cleanupErr) {
            console.warn("Fixture cleanup encountered warning (non-fatal):", cleanupErr);
        }

        try {
            server.close();
            await mongoose.disconnect();
            console.log("Disconnected from MongoDB.\n");
        } catch (closeErr) {
            console.warn("Server/Mongo close warning:", closeErr);
        }
    }

    // -------------------------------------------------------------
    // FINAL SUMMARY
    // -------------------------------------------------------------
    console.log("=======================================================");
    console.log("FINAL TEST SUMMARY");
    console.log("=======================================================");
    const passedCount = results.filter((r) => r.passed).length;
    const failedCount = results.filter((r) => !r.passed).length;
    console.log(`Total Tests Executed: ${results.length}`);
    console.log(`Tests Passed:         ${passedCount}`);
    console.log(`Tests Failed:         ${failedCount}`);
    console.log("=======================================================\n");

    if (failedCount > 0) {
        process.exit(1);
    } else {
        process.exit(0);
    }
}

runTests().catch((err) => {
    console.error("Test execution failed with error:", err);
    process.exit(1);
});
