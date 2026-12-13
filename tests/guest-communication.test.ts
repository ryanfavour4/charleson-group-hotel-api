import "dotenv/config";
import dns from "dns";
try {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
} catch {
    // ignore
}

import assert from "assert";
import axios from "axios";
import http from "http";
import mongoose from "mongoose";
import app from "../src/app";
import Admin from "../src/models/admin";
import Booking from "../src/models/booking";
import Payment from "../src/models/payment";
import Room from "../src/models/room";
import RoomTypes from "../src/models/room-type";
import Service from "../src/models/service";
import ServiceBooking from "../src/models/service-booking";
import User from "../src/models/user";
import { processPaymentVerification } from "../src/controller/payment";
import {
    cancelExpiredHolds,
    expirePendingBookings,
    sendActiveBookingReminders,
    sendBookingReminders,
} from "../src/jobs/booking";
import {
    notifyPaymentRefund,
    notifyRoomBookingCancellation,
    notifyRoomBookingCheckoutSurvey,
    notifyRoomBookingStatus,
    notifyServiceBookingCancellation,
} from "../src/utils/booking-emails";
import { runIdempotentNotification } from "../src/utils/email-notifications";
import {
    escapeHtml,
    resolveRoomBookingRecipients,
    resolveServiceBookingRecipients,
} from "../src/utils/email-recipients";
import { getEnv } from "../src/utils/env";
import { generateAdminToken, generateToken } from "../src/utils/jwt";
import genId from "../src/utils/nanoid";
import { setMailTransportForTest } from "../src/utils/send-mail";

interface SentEmailRecord {
    to: string;
    subject: string;
    html: string;
}

interface TestResult {
    name: string;
    passed: boolean;
    details: string;
}

const results: TestResult[] = [];

function record(name: string, fn: () => void | Promise<void>) {
    return (async () => {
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
    })();
}

async function runTests() {
    console.log("\n=======================================================");
    console.log("CHARLESTON LUXURY HOTEL — PHASE 3.1 GUEST EMAIL TESTS");
    console.log("=======================================================\n");

    const sentEmails: SentEmailRecord[] = [];
    let shouldFailTransport = false;
    const failingRecipients = new Set<string>();

    setMailTransportForTest(async (options) => {
        if (shouldFailTransport || failingRecipients.has(options.to.toLowerCase())) {
            throw new Error("Simulated Resend failure");
        }
        sentEmails.push({
            to: options.to,
            subject: options.subject,
            html: options.html,
        });
        return { id: `mock-msg-${sentEmails.length}` };
    });

    await mongoose.connect(getEnv("MONGODB_URI"));

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as any).port;
    const baseUrl = `http://localhost:${port}/api/v1`;

    const ts = Date.now();
    const createdBookingIds: string[] = [];
    const createdPaymentIds: string[] = [];
    const createdServiceBookingIds: string[] = [];
    const createdUserIds: string[] = [];
    const createdAdminIds: string[] = [];
    const createdRoomIds: string[] = [];
    const createdRoomTypeIds: string[] = [];
    const createdServiceIds: string[] = [];

    const originalAxiosGet = axios.get;

    try {
        // -----------------------------------------------------
        // 1. Unit Tests: Recipient Resolution & HTML Escaping
        // -----------------------------------------------------
        await record("1.1 Recipient resolution: registered user only", () => {
            const res = resolveRoomBookingRecipients({
                userId: { fullName: "Ada Booker", email: "Ada@Example.com" },
                guests: [],
            });
            assert.strictEqual(res.forGuest?.email, "ada@example.com");
            assert.strictEqual(res.forPayer?.email, "ada@example.com");
            assert.strictEqual(res.forCancellation.length, 1);
        });

        await record("1.2 Recipient resolution: manual booking actual guest only", () => {
            const res = resolveRoomBookingRecipients({
                userId: null,
                guests: [
                    {
                        firstName: "Chidi",
                        lastName: "Guest",
                        email: "Chidi@Guest.com",
                    },
                ],
            });
            assert.strictEqual(res.forGuest?.email, "chidi@guest.com");
            assert.strictEqual(res.forGuest?.name, "Chidi Guest");
            assert.strictEqual(res.forPayer?.email, "chidi@guest.com");
            assert.strictEqual(res.forCancellation.length, 1);
        });

        await record(
            "1.3 Recipient resolution: account-based booking with additional guest uses account holder as primary guest",
            () => {
                const res = resolveRoomBookingRecipients({
                    userId: { fullName: "Ryan Payer", email: "ryan@payer.com" },
                    guests: [
                        {
                            firstName: "John",
                            lastName: "Additional",
                            email: "john@guest.com",
                        },
                    ],
                });
                assert.strictEqual(res.forGuest?.email, "ryan@payer.com");
                assert.strictEqual(res.forGuest?.name, "Ryan Payer");
                assert.strictEqual(res.forPayer?.email, "ryan@payer.com");
                assert.strictEqual(res.forCancellation.length, 1);
                assert.strictEqual(res.forCancellation[0].email, "ryan@payer.com");
            },
        );

        await record(
            "1.4 Recipient resolution: identical account holder & guest deduplicated",
            () => {
                const res = resolveRoomBookingRecipients({
                    userId: { fullName: "Same Person", email: "SAME@test.com" },
                    guests: [
                        {
                            firstName: "Same",
                            lastName: "Person",
                            email: " same@test.com ",
                        },
                    ],
                });
                assert.strictEqual(res.forCancellation.length, 1);
                assert.strictEqual(res.forCancellation[0].email, "same@test.com");
            },
        );

        await record("1.5 Recipient resolution: missing recipient returns empty", () => {
            const res = resolveRoomBookingRecipients({ userId: null, guests: [] });
            assert.strictEqual(res.forGuest, null);
            assert.strictEqual(res.forPayer, null);
            assert.strictEqual(res.forCancellation.length, 0);
        });

        await record("1.6 Recipient resolution: service booking uses customerEmail", () => {
            const res = resolveServiceBookingRecipients({
                customerName: "Spa Client",
                customerEmail: "Spa@Client.com",
                user: { fullName: "Account Holder", email: "Account@User.com" },
            });
            assert.strictEqual(res.primary?.email, "spa@client.com");
            assert.strictEqual(res.primary?.name, "Spa Client");
            assert.strictEqual(res.forCancellation.length, 2);
        });

        await record("1.7 HTML escaping prevents tag injection", () => {
            const escaped = escapeHtml('<script>alert("xss")</script>');
            assert.strictEqual(
                escaped,
                "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;",
            );
        });

        // -----------------------------------------------------
        // Seed Fixtures
        // -----------------------------------------------------
        const adminDoc = await Admin.create({
            fullName: "Phase31 Admin",
            email: `p31-admin-${ts}@charleson.test`,
            userId: genId(),
            password: "Password123!",
            role: "admin",
            status: "active",
            emailVerified: true,
        });
        createdAdminIds.push(adminDoc._id.toString());
        const adminToken = generateAdminToken({ id: adminDoc._id.toString() });

        const accountUser = await User.create({
            fullName: "Ryan Account",
            email: `p31-account-${ts}@charleson.test`,
            userId: genId(),
            password: "Password123!",
            emailVerified: true,
        });
        createdUserIds.push(accountUser._id.toString());
        const userToken = generateToken({ id: accountUser._id.toString() });

        const roomType = await RoomTypes.create({
            name: `Phase31 Suite ${ts}`,
            description: "Test suite for email notifications",
            basePrice: 50000,
            maxGuests: 4,
            totalRooms: 2,
            roomSize: "40 sqm",
            bedType: "King",
            breakfastPrice: 5000,
            dinnerPrice: 0,
            allInclusivePrice: 0,
            status: "active",
            bookingAvailability: "available",
        });
        createdRoomTypeIds.push(roomType._id.toString());

        const room1 = await Room.create({
            roomNumber: `P31-1-${ts}`,
            roomCode: `P31A-${ts}`,
            floor: "1",
            roomTypeId: roomType._id,
            status: "active",
            isAvailable: true,
        });
        const room2 = await Room.create({
            roomNumber: `P31-2-${ts}`,
            roomCode: `P31B-${ts}`,
            floor: "1",
            roomTypeId: roomType._id,
            status: "active",
            isAvailable: true,
        });
        createdRoomIds.push(room1._id.toString(), room2._id.toString());

        const serviceDoc = await Service.create({
            name: `Phase31 Spa ${ts}`,
            slug: `phase31-spa-${ts}`,
            category: "spa",
            description: "Test spa",
            coverImage: new mongoose.Types.ObjectId(),
            bookingMode: "direct_booking",
            pricingMode: "fixed",
            priceUnit: "per_booking",
            price: 20000,
            status: "active",
            items: [{ name: "Massage", price: 20000, isActive: true }],
        });
        createdServiceIds.push(serviceDoc._id.toString());

        const guestEmail = `p31-guest-${ts}@charleson.test`;
        const accountEmail = accountUser.email;

        // -----------------------------------------------------
        // 2. Booking Lifecycle Notifications
        // -----------------------------------------------------
        let createdBookingId = "";
        await record(
            "2.1 Pending account booking sends pending email to account holder & counts 1 + additional guests",
            async () => {
                sentEmails.length = 0;
                const resp = await fetch(`${baseUrl}/booking/create`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${userToken}`,
                    },
                    body: JSON.stringify({
                        userId: accountUser._id.toString(),
                        roomTypeId: roomType._id.toString(),
                        roomId: room1._id.toString(),
                        bookingType: "manual",
                        checkInDate: "2027-06-10",
                        checkOutDate: "2027-06-12",
                        numberOfGuests: 1,
                        guests: [
                            {
                                firstName: "Adaeze",
                                lastName: "Okonkwo",
                                email: guestEmail,
                                phoneNumber: "+2348012345678",
                            },
                        ],
                    }),
                });
                const body: any = await resp.json();
                assert.strictEqual(resp.status, 201, body?.message);
                createdBookingId = body.booking._id;
                createdBookingIds.push(createdBookingId);
                assert.strictEqual(body.booking.numberOfGuests, 2);
                assert.strictEqual(body.booking.userId?.email, accountEmail);
                assert.strictEqual(body.booking.userId?.fullName, accountUser.fullName);

                assert.strictEqual(sentEmails.length, 1);
                assert.strictEqual(sentEmails[0].to, accountEmail);
                assert.ok(
                    sentEmails[0].subject.toLowerCase().includes("pending"),
                    `Expected pending subject, got: ${sentEmails[0].subject}`,
                );
            },
        );

        await record("2.2 Transition to hold sends hold email to account holder", async () => {
            sentEmails.length = 0;
            const resp = await fetch(
                `${baseUrl}/booking/update/${createdBookingId}/status`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${adminToken}`,
                    },
                    body: JSON.stringify({ status: "hold" }),
                },
            );
            assert.strictEqual(resp.status, 200);
            assert.strictEqual(sentEmails.length, 1);
            assert.strictEqual(sentEmails[0].to, accountEmail);
            assert.ok(sentEmails[0].subject.toLowerCase().includes("hold"));
        });

        await record(
            "2.3 Transition to confirmed sends confirmed email once (idempotent)",
            async () => {
                sentEmails.length = 0;
                const resp = await fetch(
                    `${baseUrl}/booking/update/${createdBookingId}/status`,
                    {
                        method: "PUT",
                        headers: {
                            "Content-Type": "application/json",
                            Authorization: `Bearer ${adminToken}`,
                        },
                        body: JSON.stringify({ status: "confirmed" }),
                    },
                );
                assert.strictEqual(resp.status, 200);
                assert.strictEqual(sentEmails.length, 1);
                assert.ok(sentEmails[0].subject.toLowerCase().includes("confirmed"));

                // Duplicate call prevention
                await notifyRoomBookingStatus(createdBookingId, "confirmed");
                assert.strictEqual(sentEmails.length, 1);
            },
        );

        await record(
            "2.4 Scenario A & B: Account holder only (1 guest) and Account holder + 2 additional guests (3 guests + meal pricing)",
            async () => {
                // Scenario A: Account holder only, guests: [] -> 1 guest, 2 nights, breakfast = 5000*1*2 = 10000 -> total 110000
                sentEmails.length = 0;
                const respA = await fetch(`${baseUrl}/booking/create`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${userToken}`,
                    },
                    body: JSON.stringify({
                        userId: accountUser._id.toString(),
                        roomTypeId: roomType._id.toString(),
                        roomId: room2._id.toString(),
                        bookingType: "manual",
                        checkInDate: "2027-06-20",
                        checkOutDate: "2027-06-22",
                        numberOfGuests: 1,
                        breakfast: true,
                        guests: [],
                    }),
                });
                const bodyA: any = await respA.json();
                assert.strictEqual(respA.status, 201, bodyA?.message);
                createdBookingIds.push(bodyA.booking._id);
                assert.strictEqual(bodyA.booking.numberOfGuests, 1);
                assert.strictEqual(bodyA.booking.amount, 110000);
                assert.strictEqual(bodyA.booking.userId?.email, accountEmail);
                assert.strictEqual(bodyA.booking.userId?.fullName, accountUser.fullName);
                assert.strictEqual(sentEmails.length, 1);
                assert.strictEqual(sentEmails[0].to, accountEmail);

                // Manual/admin booking without userId preserves unpopulated userId & guests[0] recipient
                sentEmails.length = 0;
                const respManual = await fetch(`${baseUrl}/booking/create`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${adminToken}`,
                    },
                    body: JSON.stringify({
                        adminId: adminDoc._id.toString(),
                        roomTypeId: roomType._id.toString(),
                        roomId: room2._id.toString(),
                        bookingType: "manual",
                        checkInDate: "2027-06-28",
                        checkOutDate: "2027-06-29",
                        numberOfGuests: 1,
                        guests: [
                            { firstName: "Manual", lastName: "Guest", email: guestEmail },
                        ],
                    }),
                });
                const bodyManual: any = await respManual.json();
                assert.strictEqual(respManual.status, 201, bodyManual?.message);
                createdBookingIds.push(bodyManual.booking._id);
                assert.strictEqual(bodyManual.booking.userId, undefined);
                assert.strictEqual(sentEmails.length, 1);
                assert.strictEqual(sentEmails[0].to, guestEmail);

                // Scenario B: Account holder + John + Peter -> 3 guests (even if stale numberOfGuests=1 sent),
                // 2 nights, breakfast = 5000*3*2 = 30000 -> total 130000; email goes to account holder, not John/Peter
                sentEmails.length = 0;
                const respB = await fetch(`${baseUrl}/booking/create`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${userToken}`,
                    },
                    body: JSON.stringify({
                        userId: accountUser._id.toString(),
                        roomTypeId: roomType._id.toString(),
                        roomId: room2._id.toString(),
                        bookingType: "manual",
                        checkInDate: "2027-06-24",
                        checkOutDate: "2027-06-26",
                        numberOfGuests: 1,
                        breakfast: true,
                        guests: [
                            { firstName: "John", lastName: "Doe", email: `john-${ts}@charleson.test` },
                            { firstName: "Peter", lastName: "Pan", email: `peter-${ts}@charleson.test` },
                        ],
                    }),
                });
                const bodyB: any = await respB.json();
                assert.strictEqual(respB.status, 201, bodyB?.message);
                createdBookingIds.push(bodyB.booking._id);
                assert.strictEqual(bodyB.booking.numberOfGuests, 3);
                assert.strictEqual(bodyB.booking.amount, 130000);
                assert.strictEqual(sentEmails.length, 1);
                assert.strictEqual(sentEmails[0].to, accountEmail);
            },
        );

        // -----------------------------------------------------
        // 3. Payment Receipts (Cash, Flutterwave, Concurrent, Failed, Pending, Service)
        // -----------------------------------------------------
        await record("3.1 Successful cash payment sends 1 receipt to payer", async () => {
            const cashBooking = await Booking.create({
                userId: accountUser._id,
                roomTypeId: roomType._id,
                roomId: room2._id,
                guests: [
                    {
                        firstName: "Cash",
                        lastName: "Guest",
                        email: guestEmail,
                        phoneNumber: "+2348011111111",
                    },
                ],
                checkInDate: new Date("2027-07-01T00:00:00.000Z"),
                checkOutDate: new Date("2027-07-03T00:00:00.000Z"),
                numberOfGuests: 1,
                bookingType: "manual",
                amount: 100000,
                status: "pending",
                paymentStatus: "not-paid",
            });
            createdBookingIds.push(cashBooking._id.toString());

            sentEmails.length = 0;
            const resp = await fetch(`${baseUrl}/payments/create`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({
                    roomBookingId: cashBooking._id.toString(),
                    amount: 100000,
                    method: "cash",
                    paymentFor: "room-booking",
                    metadata: {},
                }),
            });
            const body: any = await resp.json();
            assert.strictEqual(resp.status, 201, body?.message);
            createdPaymentIds.push(body.data._id);

            const receipts = sentEmails.filter((e) =>
                e.subject.toLowerCase().includes("receipt"),
            );
            const confirms = sentEmails.filter((e) =>
                e.subject.toLowerCase().includes("confirmed"),
            );
            assert.strictEqual(receipts.length, 1);
            assert.strictEqual(receipts[0].to, accountEmail);
            assert.strictEqual(confirms.length, 1);
            assert.strictEqual(confirms[0].to, accountEmail);
        });

        await record(
            "3.2 Pending & failed payments never send receipts",
            async () => {
                const flwBooking = await Booking.create({
                    userId: accountUser._id,
                    roomTypeId: roomType._id,
                    roomId: room2._id,
                    guests: [{ firstName: "Flw", lastName: "Guest", email: guestEmail }],
                    checkInDate: new Date("2027-08-01T00:00:00.000Z"),
                    checkOutDate: new Date("2027-08-02T00:00:00.000Z"),
                    numberOfGuests: 1,
                    bookingType: "manual",
                    amount: 50000,
                    status: "pending",
                    paymentStatus: "not-paid",
                });
                createdBookingIds.push(flwBooking._id.toString());

                const pendingPayment = await Payment.create({
                    hotelId: roomType._id, // non-null ObjectId
                    userId: accountUser._id,
                    paymentFor: "room-booking",
                    roomBookingId: flwBooking._id,
                    amount: 50000,
                    method: "flutterwave",
                    status: "pending",
                    reference: `P31-FAIL-${ts}`,
                });
                createdPaymentIds.push(pendingPayment._id.toString());

                sentEmails.length = 0;
                (axios as any).get = async () => ({
                    data: {
                        status: "success",
                        message: "Fetched",
                        data: { status: "failed", amount: 50000, currency: "NGN" },
                    },
                });
                const resFail = await processPaymentVerification(pendingPayment.reference);
                assert.strictEqual(resFail.verified, false);
                assert.strictEqual(sentEmails.length, 0);
            },
        );

        await record(
            "3.3 Concurrent Flutterwave redirect + webhook sends exactly 1 receipt & 1 confirmation",
            async () => {
                const flwBooking = await Booking.create({
                    userId: accountUser._id,
                    roomTypeId: roomType._id,
                    roomId: room2._id,
                    guests: [{ firstName: "Flw2", lastName: "Guest", email: guestEmail }],
                    checkInDate: new Date("2027-08-10T00:00:00.000Z"),
                    checkOutDate: new Date("2027-08-11T00:00:00.000Z"),
                    numberOfGuests: 1,
                    bookingType: "manual",
                    amount: 50000,
                    status: "pending",
                    paymentStatus: "not-paid",
                });
                createdBookingIds.push(flwBooking._id.toString());

                const flwPayment = await Payment.create({
                    hotelId: roomType._id,
                    userId: accountUser._id,
                    paymentFor: "room-booking",
                    roomBookingId: flwBooking._id,
                    amount: 50000,
                    method: "flutterwave",
                    status: "pending",
                    reference: `P31-CONC-${ts}`,
                });
                createdPaymentIds.push(flwPayment._id.toString());

                sentEmails.length = 0;
                (axios as any).get = async () => ({
                    data: {
                        status: "success",
                        message: "Verified",
                        data: { status: "successful", amount: 50000, currency: "NGN" },
                    },
                });

                const settled = await Promise.allSettled([
                    processPaymentVerification(flwPayment.reference),
                    processPaymentVerification(flwPayment.reference),
                ]);
                assert.ok(
                    settled.some((r) => r.status === "fulfilled"),
                    "At least one verification must succeed",
                );

                const receipts = sentEmails.filter((e) =>
                    e.subject.toLowerCase().includes("receipt"),
                );
                const confirms = sentEmails.filter((e) =>
                    e.subject.toLowerCase().includes("confirmed"),
                );
                assert.strictEqual(receipts.length, 1);
                assert.strictEqual(receipts[0].to, accountEmail);
                assert.strictEqual(confirms.length, 1);
                assert.strictEqual(confirms[0].to, accountEmail);
            },
        );

        await record("3.4 Service booking cash payment sends 1 receipt", async () => {
            const sb = await ServiceBooking.create({
                bookingReference: `SBK-P31-${ts}`,
                service: serviceDoc._id,
                user: accountUser._id,
                customerName: "Service Customer",
                customerEmail: `service-cust-${ts}@charleson.test`,
                customerPhone: "+2348099999999",
                totalAmount: 20000,
                amount: 20000,
                status: "pending",
                paymentStatus: "pending",
            });
            createdServiceBookingIds.push(sb._id.toString());

            sentEmails.length = 0;
            const resp = await fetch(
                `${baseUrl}/service-bookings/payment-status/${sb._id}`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${adminToken}`,
                    },
                    body: JSON.stringify({ paymentStatus: "paid", method: "cash" }),
                },
            );
            assert.strictEqual(resp.status, 200);

            const createdPmts = await Payment.find({ serviceBookingId: sb._id });
            createdPmts.forEach((p) => createdPaymentIds.push(p._id.toString()));

            assert.strictEqual(sentEmails.length, 1);
            assert.strictEqual(
                sentEmails[0].to,
                `service-cust-${ts}@charleson.test`,
            );
            assert.ok(sentEmails[0].subject.toLowerCase().includes("receipt"));
        });

        // -----------------------------------------------------
        // 4. Cancellation, Expiry & Refunds
        // -----------------------------------------------------
        await record(
            "4.1 Successful account-based cancellation notifies account holder once; failed cancellation sends nothing",
            async () => {
                sentEmails.length = 0;
                const resp = await fetch(
                    `${baseUrl}/booking/update/${createdBookingId}/status`,
                    {
                        method: "PUT",
                        headers: {
                            "Content-Type": "application/json",
                            Authorization: `Bearer ${adminToken}`,
                        },
                        body: JSON.stringify({ status: "cancelled" }),
                    },
                );
                assert.strictEqual(resp.status, 200);
                assert.strictEqual(sentEmails.length, 1);
                assert.strictEqual(sentEmails[0].to, accountEmail);

                // Failed cancellation (already cancelled -> invalid transition)
                sentEmails.length = 0;
                const failResp = await fetch(
                    `${baseUrl}/booking/update/${createdBookingId}/status`,
                    {
                        method: "PUT",
                        headers: {
                            "Content-Type": "application/json",
                            Authorization: `Bearer ${adminToken}`,
                        },
                        body: JSON.stringify({ status: "cancelled" }),
                    },
                );
                assert.strictEqual(failResp.status, 400);
                assert.strictEqual(sentEmails.length, 0);
            },
        );

        await record(
            "4.1b Manual booking cancellation (without userId) notifies guests[0]",
            async () => {
                const manualCancel = await Booking.create({
                    adminId: adminDoc._id,
                    roomTypeId: roomType._id,
                    roomId: room2._id,
                    guests: [{ firstName: "John", lastName: "Manual", email: guestEmail }],
                    checkInDate: new Date("2027-10-01T00:00:00.000Z"),
                    checkOutDate: new Date("2027-10-02T00:00:00.000Z"),
                    numberOfGuests: 1,
                    bookingType: "manual",
                    amount: 50000,
                    status: "pending",
                    paymentStatus: "not-paid",
                });
                createdBookingIds.push(manualCancel._id.toString());

                sentEmails.length = 0;
                const resp = await fetch(
                    `${baseUrl}/booking/update/${manualCancel._id}/status`,
                    {
                        method: "PUT",
                        headers: {
                            "Content-Type": "application/json",
                            Authorization: `Bearer ${adminToken}`,
                        },
                        body: JSON.stringify({ status: "cancelled" }),
                    },
                );
                assert.strictEqual(resp.status, 200);
                assert.strictEqual(sentEmails.length, 1);
                assert.strictEqual(sentEmails[0].to, guestEmail);
            },
        );

        await record(
            "4.1c Service booking cancellation partial failure & independent per-recipient retry",
            async () => {
                const sbCancel = await ServiceBooking.create({
                    bookingReference: `SBK-CANC-${ts}`,
                    service: serviceDoc._id,
                    user: accountUser._id,
                    customerName: "Service Cancel",
                    customerEmail: guestEmail,
                    customerPhone: "+2348099999999",
                    totalAmount: 20000,
                    amount: 20000,
                    status: "cancelled",
                    paymentStatus: "pending",
                });
                createdServiceBookingIds.push(sbCancel._id.toString());

                // Guest succeeds, account holder fails -> retry sends only to account holder
                sentEmails.length = 0;
                failingRecipients.add(accountEmail);
                await notifyServiceBookingCancellation(sbCancel._id.toString());
                assert.strictEqual(sentEmails.length, 1);
                assert.strictEqual(sentEmails[0].to, guestEmail);

                failingRecipients.delete(accountEmail);
                sentEmails.length = 0;
                await Promise.all([
                    notifyServiceBookingCancellation(sbCancel._id.toString()),
                    notifyServiceBookingCancellation(sbCancel._id.toString()),
                ]);
                assert.strictEqual(sentEmails.length, 1);
                assert.strictEqual(sentEmails[0].to, accountEmail);
            },
        );

        await record(
            "4.1d Cancellation succeeds when all email deliveries fail, and concurrent retry delivers once",
            async () => {
                const b = await Booking.create({
                    userId: accountUser._id,
                    roomTypeId: roomType._id,
                    roomId: room2._id,
                    guests: [{ firstName: "All", lastName: "Fail", email: guestEmail }],
                    checkInDate: new Date("2027-10-10T00:00:00.000Z"),
                    checkOutDate: new Date("2027-10-11T00:00:00.000Z"),
                    numberOfGuests: 2,
                    bookingType: "manual",
                    amount: 50000,
                    status: "pending",
                    paymentStatus: "not-paid",
                });
                createdBookingIds.push(b._id.toString());

                sentEmails.length = 0;
                shouldFailTransport = true;
                const resp = await fetch(
                    `${baseUrl}/booking/update/${b._id}/status`,
                    {
                        method: "PUT",
                        headers: {
                            "Content-Type": "application/json",
                            Authorization: `Bearer ${adminToken}`,
                        },
                        body: JSON.stringify({ status: "cancelled" }),
                    },
                );
                shouldFailTransport = false;
                assert.strictEqual(resp.status, 200);
                assert.strictEqual(sentEmails.length, 0);

                // Retry recovers once to account holder
                await Promise.all([
                    notifyRoomBookingCancellation(b._id.toString()),
                    notifyRoomBookingCancellation(b._id.toString()),
                ]);
                assert.strictEqual(sentEmails.length, 1);
                assert.strictEqual(sentEmails[0].to, accountEmail);
            },
        );

        await record(
            "4.2 Expiry notifies only genuinely expired pending & hold bookings",
            async () => {
                const expiredPending = await Booking.create({
                    userId: accountUser._id,
                    roomTypeId: roomType._id,
                    roomId: room2._id,
                    guests: [{ firstName: "Exp", lastName: "P", email: guestEmail }],
                    checkInDate: new Date("2020-01-01T00:00:00.000Z"),
                    checkOutDate: new Date("2020-01-02T00:00:00.000Z"),
                    numberOfGuests: 1,
                    bookingType: "manual",
                    amount: 50000,
                    status: "pending",
                    paymentStatus: "not-paid",
                });
                const futurePending = await Booking.create({
                    userId: accountUser._id,
                    roomTypeId: roomType._id,
                    roomId: room2._id,
                    guests: [{ firstName: "Fut", lastName: "P", email: guestEmail }],
                    checkInDate: new Date("2029-01-01T00:00:00.000Z"),
                    checkOutDate: new Date("2029-01-02T00:00:00.000Z"),
                    numberOfGuests: 1,
                    bookingType: "manual",
                    amount: 50000,
                    status: "pending",
                    paymentStatus: "not-paid",
                });
                const expiredHold = await Booking.create({
                    userId: accountUser._id,
                    roomTypeId: roomType._id,
                    roomId: room2._id,
                    guests: [{ firstName: "Exp", lastName: "H", email: guestEmail }],
                    checkInDate: new Date("2027-09-01T00:00:00.000Z"),
                    checkOutDate: new Date("2027-09-02T00:00:00.000Z"),
                    numberOfGuests: 1,
                    bookingType: "manual",
                    amount: 50000,
                    status: "hold",
                    paymentStatus: "not-paid",
                });
                await Booking.collection.updateOne(
                    { _id: expiredHold._id },
                    { $set: { createdAt: new Date(Date.now() - 30 * 3600 * 1000) } },
                );
                createdBookingIds.push(
                    expiredPending._id.toString(),
                    futurePending._id.toString(),
                    expiredHold._id.toString(),
                );

                sentEmails.length = 0;
                await expirePendingBookings();
                await cancelExpiredHolds();

                const expiryMails = sentEmails.filter(
                    (e) =>
                        e.html.includes(expiredPending._id.toString()) ||
                        e.html.includes(expiredHold._id.toString()),
                );
                assert.strictEqual(expiryMails.length, 2);
                assert.ok(expiryMails.every((e) => e.to === accountEmail));
                assert.strictEqual(
                    sentEmails.some((e) => e.html.includes(futurePending._id.toString())),
                    false,
                );

                // Re-running does not duplicate
                sentEmails.length = 0;
                await expirePendingBookings();
                await cancelExpiredHolds();
                assert.strictEqual(sentEmails.length, 0);
            },
        );

        await record(
            "4.3 Refund confirmation: sent once after refund, skipped on failed refund, supports stale claim & retry",
            async () => {
                const pmt = await Payment.create({
                    hotelId: roomType._id,
                    userId: accountUser._id,
                    paymentFor: "room-booking",
                    roomBookingId: createdBookingIds[0],
                    amount: 50000,
                    method: "flutterwave",
                    status: "successful",
                    paidAt: new Date(),
                    reference: `P31-REF-${ts}`,
                });
                createdPaymentIds.push(pmt._id.toString());

                sentEmails.length = 0;
                const resp = await fetch(`${baseUrl}/payments/${pmt._id}/refund`, {
                    method: "PATCH",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${adminToken}`,
                    },
                    body: JSON.stringify({ reason: "Test refund" }),
                });
                assert.strictEqual(resp.status, 200);
                assert.strictEqual(sentEmails.length, 1);
                assert.strictEqual(sentEmails[0].to, accountEmail);
                assert.ok(sentEmails[0].subject.toLowerCase().includes("refund"));

                // Failed second refund attempt sends 0
                sentEmails.length = 0;
                const failRefund = await fetch(
                    `${baseUrl}/payments/${pmt._id}/refund`,
                    {
                        method: "PATCH",
                        headers: {
                            "Content-Type": "application/json",
                            Authorization: `Bearer ${adminToken}`,
                        },
                        body: JSON.stringify({ reason: "Duplicate" }),
                    },
                );
                assert.strictEqual(failRefund.status, 400);
                assert.strictEqual(sentEmails.length, 0);

                // Concurrent duplicate notification attempt + stale claim recovery
                await Payment.updateOne(
                    { _id: pmt._id },
                    {
                        $set: {
                            "notifications.refund": {
                                status: "sending",
                                claimedAt: new Date(Date.now() - 10 * 60 * 1000),
                            },
                        },
                    },
                );
                sentEmails.length = 0;
                await Promise.all([
                    notifyPaymentRefund(pmt._id.toString()),
                    notifyPaymentRefund(pmt._id.toString()),
                ]);
                assert.strictEqual(sentEmails.length, 1);

                // Failed send remains retryable
                await Payment.updateOne(
                    { _id: pmt._id },
                    { $unset: { "notifications.refund": 1 } },
                );
                shouldFailTransport = true;
                const failedOutcome = await runIdempotentNotification({
                    model: Payment,
                    documentId: pmt._id,
                    key: "refund",
                    send: async () => {
                        throw new Error("Simulated provider outage");
                    },
                });
                shouldFailTransport = false;
                assert.strictEqual(failedOutcome.outcome, "failed");

                sentEmails.length = 0;
                const retryOutcome = await notifyPaymentRefund(pmt._id.toString());
                assert.strictEqual(retryOutcome.outcome, "sent");
                assert.strictEqual(sentEmails.length, 1);
            },
        );

        // -----------------------------------------------------
        // 5. Reminders: RoomType Populated, Actual Guest, Manual Booking, WAT Boundary, Idempotency
        // -----------------------------------------------------
        await record(
            "5.1 Pre-arrival & same-day reminders populate roomType, use actual guest, support manual booking, and respect WAT midnight",
            async () => {
                // Use 2027-11-15T00:00:00.000Z checkIn
                const checkIn = new Date("2027-11-15T00:00:00.000Z");
                const manualEmail = `p31-manual-${ts}@charleson.test`;

                const manualBooking = await Booking.create({
                    adminId: adminDoc._id,
                    roomTypeId: roomType._id,
                    roomId: room2._id,
                    guests: [
                        {
                            firstName: "Manual",
                            lastName: "Guest",
                            email: manualEmail,
                        },
                    ],
                    checkInDate: checkIn,
                    checkOutDate: new Date("2027-11-16T00:00:00.000Z"),
                    numberOfGuests: 2,
                    bookingType: "manual",
                    amount: 50000,
                    status: "confirmed",
                    paymentStatus: "paid",
                });
                createdBookingIds.push(manualBooking._id.toString());

                // 24h pre-arrival: referenceNow = 2027-11-14T10:00:00.000Z
                sentEmails.length = 0;
                await sendBookingReminders(new Date("2027-11-14T10:00:00.000Z"));
                assert.strictEqual(sentEmails.length, 1);
                assert.strictEqual(sentEmails[0].to, manualEmail);
                assert.ok(sentEmails[0].html.includes(roomType.name));

                // Re-run does not duplicate
                await sendBookingReminders(new Date("2027-11-14T10:00:00.000Z"));
                assert.strictEqual(sentEmails.length, 1);

                // WAT boundary: 2027-11-14T22:30:00.000Z is 2027-11-14 23:30 WAT (NOT Nov 15 yet)
                sentEmails.length = 0;
                await sendActiveBookingReminders(new Date("2027-11-14T22:30:00.000Z"));
                assert.strictEqual(sentEmails.length, 0);

                // WAT boundary: 2027-11-14T23:30:00.000Z is 2027-11-15 00:30 WAT (IS Nov 15!)
                await sendActiveBookingReminders(new Date("2027-11-14T23:30:00.000Z"));
                assert.strictEqual(sentEmails.length, 1);
                assert.strictEqual(sentEmails[0].to, manualEmail);
                assert.ok(sentEmails[0].html.includes(roomType.name));

                // Re-run does not duplicate
                await sendActiveBookingReminders(new Date("2027-11-14T23:30:00.000Z"));
                assert.strictEqual(sentEmails.length, 1);
            },
        );

        // -----------------------------------------------------
        // 6. Checkout Survey: Non-Blocking on Email Failure, Actual Guest, No Duplicates
        // -----------------------------------------------------
        await record(
            "6.1 Checkout succeeds even if email fails, and survey goes to actual guest once",
            async () => {
                const checkoutBooking = await Booking.create({
                    userId: accountUser._id,
                    roomTypeId: roomType._id,
                    roomId: room2._id,
                    guests: [
                        {
                            firstName: "Checkout",
                            lastName: "Guest",
                            email: guestEmail,
                        },
                    ],
                    checkInDate: new Date("2027-12-01T00:00:00.000Z"),
                    checkOutDate: new Date("2027-12-02T00:00:00.000Z"),
                    numberOfGuests: 1,
                    bookingType: "manual",
                    amount: 50000,
                    status: "checked-in",
                    paymentStatus: "paid",
                });
                createdBookingIds.push(checkoutBooking._id.toString());

                shouldFailTransport = true;
                const resp = await fetch(
                    `${baseUrl}/booking/update/${checkoutBooking._id}/status`,
                    {
                        method: "PUT",
                        headers: {
                            "Content-Type": "application/json",
                            Authorization: `Bearer ${adminToken}`,
                        },
                        body: JSON.stringify({ status: "checked-out" }),
                    },
                );
                shouldFailTransport = false;

                assert.strictEqual(resp.status, 200);
                const updated = await Booking.findById(checkoutBooking._id);
                assert.strictEqual(updated?.status, "checked-out");
                assert.strictEqual(updated?.surveySent, false);

                // Retry when transport recovers -> sends once to account holder
                sentEmails.length = 0;
                await notifyRoomBookingCheckoutSurvey(checkoutBooking._id.toString());
                assert.strictEqual(sentEmails.length, 1);
                assert.strictEqual(sentEmails[0].to, accountEmail);

                // Second attempt -> no duplicate
                await notifyRoomBookingCheckoutSurvey(checkoutBooking._id.toString());
                assert.strictEqual(sentEmails.length, 1);
            },
        );
    } finally {
        axios.get = originalAxiosGet;
        setMailTransportForTest(null);

        if (createdPaymentIds.length) {
            await Payment.deleteMany({ _id: { $in: createdPaymentIds } });
        }
        if (createdBookingIds.length) {
            await Booking.deleteMany({ _id: { $in: createdBookingIds } }).setOptions({
                includeDeleted: true,
            });
        }
        if (createdServiceBookingIds.length) {
            await ServiceBooking.deleteMany({
                _id: { $in: createdServiceBookingIds },
            }).setOptions({ includeDeleted: true });
        }
        if (createdRoomIds.length) {
            await Room.deleteMany({ _id: { $in: createdRoomIds } });
        }
        if (createdRoomTypeIds.length) {
            await RoomTypes.deleteMany({ _id: { $in: createdRoomTypeIds } });
        }
        if (createdServiceIds.length) {
            await Service.deleteMany({ _id: { $in: createdServiceIds } });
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
