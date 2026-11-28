import "dotenv/config";
import dns from "dns";
try {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
} catch (e) {}

import http from "http";
import mongoose from "mongoose";
import app from "../src/app";
import Admin from "../src/models/admin";
import RoomTypes from "../src/models/room-type";
import { generateAdminToken } from "../src/utils/jwt";
import genId from "../src/utils/nanoid";
import { getEnv } from "../src/utils/env";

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
    console.log("CHARLESTON LUXURY HOTEL — ROOM PRICING SECURITY TESTS");
    console.log("=======================================================\n");

    console.log("Connecting to MongoDB Atlas...");
    await mongoose.connect(getEnv("MONGODB_URI"));
    console.log("Connected to MongoDB successfully.\n");

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address() as any;
    const port = address.port;
    const baseUrl = `http://localhost:${port}/api/v1/room-types`;
    console.log(`Ephemeral test server listening on http://localhost:${port}\n`);

    const timestamp = Date.now();
    const testStaffEmail = `test-staff-pricing-${timestamp}@charleson.test`;
    const testAdminEmail = `test-admin-pricing-${timestamp}@charleson.test`;
    const testSuperEmail = `test-super-pricing-${timestamp}@charleson.test`;

    let staffDoc: any;
    let adminDoc: any;
    let superDoc: any;

    let staffToken: string;
    let adminToken: string;
    let superToken: string;

    let testRoomType: any;
    const createdRoomTypeIds: string[] = [];

    try {
        // 1. Create test admin accounts
        staffDoc = await Admin.create({
            fullName: "Pricing Test Staff",
            email: testStaffEmail,
            userId: genId(),
            password: "Password123!",
            role: "staff",
            status: "active",
            emailVerified: true,
        });

        adminDoc = await Admin.create({
            fullName: "Pricing Test Ordinary Admin",
            email: testAdminEmail,
            userId: genId(),
            password: "Password123!",
            role: "admin",
            status: "active",
            emailVerified: true,
        });

        superDoc = await Admin.create({
            fullName: "Pricing Test Super Admin",
            email: testSuperEmail,
            userId: genId(),
            password: "Password123!",
            role: "super-admin",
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
        superToken = generateAdminToken({
            id: superDoc._id,
            email: superDoc.email,
            fullName: superDoc.fullName,
            role: superDoc.role,
            userId: superDoc.userId,
        });

        // 2. Create initial test Room Type
        testRoomType = await RoomTypes.create({
            name: `Test Luxury Suite ${timestamp}`,
            slug: `test-luxury-suite-${timestamp}`,
            description: "Initial pristine description",
            amenities: ["WiFi", "Air Conditioning", "Ocean View"],
            bedType: "King Sized Bed",
            roomSize: "65 sqm",
            totalRooms: 4,
            maxGuests: 2,
            basePrice: 50000,
            breakfastPrice: 5000,
            dinnerPrice: 10000,
            allInclusivePrice: 20000,
            airportPickupPrice: 8000,
            discountPercent: 0,
            status: "active",
            pendingPriceChange: {
                status: "none",
            },
        });
        createdRoomTypeIds.push(testRoomType._id.toString());
        const roomTypeId = testRoomType._id.toString();

        // -------------------------------------------------------------
        // TEST 1: Staff cannot directly change basePrice through general update endpoint
        // -------------------------------------------------------------
        {
            const res = await fetch(`${baseUrl}/update/${roomTypeId}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({
                    basePrice: 99999,
                }),
            });
            const data: any = await res.json();
            const dbRoom = await RoomTypes.findById(roomTypeId).lean();

            const passed =
                res.status === 200 &&
                dbRoom?.basePrice === 50000 &&
                dbRoom?.pendingPriceChange?.status === "pending" &&
                dbRoom?.pendingPriceChange?.basePrice === 99999;

            recordResult(
                1,
                "Staff cannot directly change basePrice through the general update endpoint",
                passed,
                `HTTP: ${res.status}, Active basePrice in DB: ${dbRoom?.basePrice} (Expected 50000), Pending basePrice: ${dbRoom?.pendingPriceChange?.basePrice} (Expected 99999)`
            );
        }

        // -------------------------------------------------------------
        // TEST 2: Ordinary administrators cannot directly change room prices
        // -------------------------------------------------------------
        {
            const res = await fetch(`${baseUrl}/update/${roomTypeId}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({
                    basePrice: 88888,
                    breakfastPrice: 7500,
                }),
            });
            const data: any = await res.json();
            const dbRoom = await RoomTypes.findById(roomTypeId).lean();

            const passed =
                res.status === 200 &&
                dbRoom?.basePrice === 50000 &&
                dbRoom?.breakfastPrice === 5000 &&
                dbRoom?.pendingPriceChange?.status === "pending" &&
                dbRoom?.pendingPriceChange?.basePrice === 88888 &&
                dbRoom?.pendingPriceChange?.breakfastPrice === 7500;

            recordResult(
                2,
                "Ordinary administrators cannot directly change room prices",
                passed,
                `HTTP: ${res.status}, Active basePrice: ${dbRoom?.basePrice} (Expected 50000), Pending basePrice: ${dbRoom?.pendingPriceChange?.basePrice} (Expected 88888)`
            );
        }

        // -------------------------------------------------------------
        // TEST 3: Super Admins can legitimately change room prices
        // -------------------------------------------------------------
        {
            const res = await fetch(`${baseUrl}/update/${roomTypeId}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${superToken}`,
                },
                body: JSON.stringify({
                    basePrice: 75000,
                    breakfastPrice: 6000,
                }),
            });
            const data: any = await res.json();
            const dbRoom = await RoomTypes.findById(roomTypeId).lean();

            const passed =
                res.status === 200 &&
                dbRoom?.basePrice === 75000 &&
                dbRoom?.breakfastPrice === 6000 &&
                dbRoom?.pendingPriceChange?.status === "none";

            recordResult(
                3,
                "Super Admins can legitimately change room prices",
                passed,
                `HTTP: ${res.status}, Active basePrice in DB: ${dbRoom?.basePrice} (Expected 75000), Pending status: "${dbRoom?.pendingPriceChange?.status}" (Expected "none")`
            );
        }

        // -------------------------------------------------------------
        // TEST 4: Staff price requests enter the existing approval workflow
        // -------------------------------------------------------------
        {
            const res = await fetch(`${baseUrl}/update/price-request/${roomTypeId}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({
                    basePrice: 110000,
                    dinnerPrice: 14000,
                }),
            });
            const data: any = await res.json();
            const dbRoom = await RoomTypes.findById(roomTypeId).lean();

            // Also verify Super Admin can see it in pending-approvals list
            const approvalsRes = await fetch(`${baseUrl}/pending-approvals`, {
                headers: { Authorization: `Bearer ${superToken}` },
            });
            const approvalsData: any = await approvalsRes.json();
            const isInApprovals = approvalsData?.data?.some((r: any) => r._id?.toString() === roomTypeId);

            const passed =
                res.status === 200 &&
                dbRoom?.pendingPriceChange?.status === "pending" &&
                dbRoom?.pendingPriceChange?.basePrice === 110000 &&
                dbRoom?.pendingPriceChange?.dinnerPrice === 14000 &&
                dbRoom?.pendingPriceChange?.requestedBy?.toString() === staffDoc._id.toString() &&
                isInApprovals === true;

            recordResult(
                4,
                "Staff price requests enter the existing approval workflow",
                passed,
                `HTTP: ${res.status}, Pending status: "${dbRoom?.pendingPriceChange?.status}", RequestedBy: ${dbRoom?.pendingPriceChange?.requestedBy}, Present in pending-approvals: ${isInApprovals}`
            );
        }

        // -------------------------------------------------------------
        // TEST 5: Ordinary administrator price requests enter the existing approval workflow
        // -------------------------------------------------------------
        {
            const res = await fetch(`${baseUrl}/update/price-request/${roomTypeId}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({
                    basePrice: 125000,
                    allInclusivePrice: 30000,
                }),
            });
            const data: any = await res.json();
            const dbRoom = await RoomTypes.findById(roomTypeId).lean();

            const passed =
                res.status === 200 &&
                dbRoom?.pendingPriceChange?.status === "pending" &&
                dbRoom?.pendingPriceChange?.basePrice === 125000 &&
                dbRoom?.pendingPriceChange?.allInclusivePrice === 30000 &&
                dbRoom?.pendingPriceChange?.requestedBy?.toString() === adminDoc._id.toString();

            recordResult(
                5,
                "Ordinary administrator price requests enter the existing approval workflow",
                passed,
                `HTTP: ${res.status}, Pending basePrice: ${dbRoom?.pendingPriceChange?.basePrice} (Expected 125000), RequestedBy: ${dbRoom?.pendingPriceChange?.requestedBy}`
            );
        }

        // -------------------------------------------------------------
        // TEST 6: Pending price changes do not alter active prices
        // -------------------------------------------------------------
        {
            const dbRoom = await RoomTypes.findById(roomTypeId).lean();
            const passed =
                dbRoom?.pendingPriceChange?.status === "pending" &&
                dbRoom?.basePrice === 75000 && // active price remains 75000 from Test 3
                dbRoom?.pendingPriceChange?.basePrice === 125000;

            recordResult(
                6,
                "Pending price changes do not alter active prices",
                passed,
                `Active basePrice: ${dbRoom?.basePrice} (Unchanged at 75000), Pending basePrice: ${dbRoom?.pendingPriceChange?.basePrice} (125000)`
            );
        }

        // -------------------------------------------------------------
        // TEST 7: Super Admin approval updates the active price
        // -------------------------------------------------------------
        {
            const res = await fetch(`${baseUrl}/accept-reject-price/${roomTypeId}`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${superToken}`,
                },
                body: JSON.stringify({
                    action: "accepted",
                }),
            });
            const data: any = await res.json();
            const dbRoom = await RoomTypes.findById(roomTypeId).lean();

            const passed =
                res.status === 200 &&
                dbRoom?.basePrice === 125000 &&
                dbRoom?.allInclusivePrice === 30000 &&
                dbRoom?.pendingPriceChange?.status === "accepted" &&
                dbRoom?.pendingPriceChange?.reviewedBy?.toString() === superDoc._id.toString();

            recordResult(
                7,
                "Super Admin approval updates the active price",
                passed,
                `HTTP: ${res.status}, Active basePrice after approval: ${dbRoom?.basePrice} (Expected 125000), Status: "${dbRoom?.pendingPriceChange?.status}"`
            );
        }

        // -------------------------------------------------------------
        // TEST 8: Rejected price changes leave the active price unchanged
        // -------------------------------------------------------------
        {
            // First, submit a new price request as staff
            await fetch(`${baseUrl}/update/${roomTypeId}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({
                    basePrice: 250000,
                }),
            });

            // Super Admin rejects it
            const res = await fetch(`${baseUrl}/accept-reject-price/${roomTypeId}`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${superToken}`,
                },
                body: JSON.stringify({
                    action: "rejected",
                }),
            });
            const data: any = await res.json();
            const dbRoom = await RoomTypes.findById(roomTypeId).lean();

            const passed =
                res.status === 200 &&
                dbRoom?.basePrice === 125000 && // active basePrice remains 125000
                dbRoom?.pendingPriceChange?.status === "rejected" &&
                dbRoom?.pendingPriceChange?.reviewedBy?.toString() === superDoc._id.toString();

            recordResult(
                8,
                "Rejected price changes leave the active price unchanged",
                passed,
                `HTTP: ${res.status}, Active basePrice after rejection: ${dbRoom?.basePrice} (Expected 125000), Status: "${dbRoom?.pendingPriceChange?.status}"`
            );
        }

        // -------------------------------------------------------------
        // TEST 9: General non-pricing room-type updates continue working
        // -------------------------------------------------------------
        {
            const res = await fetch(`${baseUrl}/update/${roomTypeId}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({
                    description: "Updated luxury suite with ocean balcony and sunset view",
                    maxGuests: 4,
                    roomSize: "75 sqm",
                }),
            });
            const data: any = await res.json();
            const dbRoom = await RoomTypes.findById(roomTypeId).lean();

            const passed =
                res.status === 200 &&
                dbRoom?.description === "Updated luxury suite with ocean balcony and sunset view" &&
                dbRoom?.maxGuests === 4 &&
                dbRoom?.roomSize === "75 sqm" &&
                dbRoom?.basePrice === 125000; // price unchanged

            recordResult(
                9,
                "General non-pricing room-type updates continue working",
                passed,
                `HTTP: ${res.status}, Updated description: "${dbRoom?.description?.slice(0, 30)}...", maxGuests: ${dbRoom?.maxGuests}, active basePrice: ${dbRoom?.basePrice}`
            );
        }

        // -------------------------------------------------------------
        // TEST 10: Attempts to inject pricing fields through unrelated update fields cannot bypass approval
        // -------------------------------------------------------------
        {
            const res = await fetch(`${baseUrl}/update/${roomTypeId}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({
                    description: "Inject attempt payload",
                    basePrice: 1500,
                    pendingPriceChange: {
                        status: "accepted",
                        basePrice: 1500,
                    },
                    "pendingPriceChange.status": "accepted",
                }),
            });
            const data: any = await res.json();
            const dbRoom = await RoomTypes.findById(roomTypeId).lean();

            const passed =
                res.status === 200 &&
                dbRoom?.description === "Inject attempt payload" &&
                dbRoom?.basePrice === 125000 && // active price was NOT set to 1500
                dbRoom?.pendingPriceChange?.status === "pending" && // injected "accepted" was rejected/overridden
                dbRoom?.pendingPriceChange?.basePrice === 1500;

            recordResult(
                10,
                "Attempts to inject pricing fields through unrelated update fields cannot bypass approval",
                passed,
                `HTTP: ${res.status}, Active basePrice in DB: ${dbRoom?.basePrice} (Expected 125000), Pending status: "${dbRoom?.pendingPriceChange?.status}" (Expected "pending", not "accepted")`
            );
        }

        // -------------------------------------------------------------
        // TEST 11: Every other discovered price-changing endpoint enforces the same permissions
        // -------------------------------------------------------------
        {
            // 11A: Staff cannot approve/reject price changes
            const staffApprovalRes = await fetch(`${baseUrl}/accept-reject-price/${roomTypeId}`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({ action: "accepted" }),
            });

            // 11B: Ordinary admin cannot approve/reject price changes
            const adminApprovalRes = await fetch(`${baseUrl}/accept-reject-price/${roomTypeId}`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({ action: "accepted" }),
            });

            // 11C: Staff cannot view pending price requests
            const staffPendingRes = await fetch(`${baseUrl}/pending-approvals`, {
                headers: { Authorization: `Bearer ${staffToken}` },
            });

            // 11D: Ordinary admin cannot view pending price requests
            const adminPendingRes = await fetch(`${baseUrl}/pending-approvals`, {
                headers: { Authorization: `Bearer ${adminToken}` },
            });

            // 11E: Staff cannot delete room types
            const staffDeleteRes = await fetch(`${baseUrl}/delete/${roomTypeId}`, {
                method: "DELETE",
                headers: { Authorization: `Bearer ${staffToken}` },
            });

            // 11F: Staff cannot create room types
            const staffCreateRes = await fetch(`${baseUrl}/create`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({
                    name: `Staff Rogue Room ${timestamp}`,
                    bedType: "Twin Bed",
                    roomSize: "30 sqm",
                    basePrice: 1000,
                    totalRooms: 1,
                    maxGuests: 2,
                }),
            });

            // 11G: Ordinary Admin creating room type queues price approval and creates as inactive
            const adminCreateRes = await fetch(`${baseUrl}/create`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({
                    name: `Admin New Room ${timestamp}`,
                    bedType: "Twin Bed",
                    roomSize: "35 sqm",
                    basePrice: 45000,
                    totalRooms: 2,
                    maxGuests: 2,
                }),
            });
            const adminCreateData: any = await adminCreateRes.json();
            const createdRoomId = adminCreateData?.data?._id?.toString();
            if (createdRoomId) createdRoomTypeIds.push(createdRoomId);

            const createdDbRoom = createdRoomId ? await RoomTypes.findById(createdRoomId).lean() : null;

            const passed =
                staffApprovalRes.status === 403 &&
                adminApprovalRes.status === 403 &&
                staffPendingRes.status === 403 &&
                adminPendingRes.status === 403 &&
                staffDeleteRes.status === 403 &&
                staffCreateRes.status === 403 &&
                adminCreateRes.status === 201 &&
                createdDbRoom?.status === "inactive" &&
                createdDbRoom?.pendingPriceChange?.status === "pending" &&
                createdDbRoom?.pendingPriceChange?.basePrice === 45000;

            recordResult(
                11,
                "Every other discovered price-changing endpoint enforces the same permissions",
                passed,
                `Staff Approval: ${staffApprovalRes.status} (403), Admin Approval: ${adminApprovalRes.status} (403), Staff Pending List: ${staffPendingRes.status} (403), Staff Delete: ${staffDeleteRes.status} (403), Staff Create: ${staffCreateRes.status} (403), Admin Create: ${adminCreateRes.status} (201, status: "${createdDbRoom?.status}", pending: "${createdDbRoom?.pendingPriceChange?.status}")`
            );
        }

    } finally {
        console.log("\nCleaning up test fixtures from database...");

        // Clean up test room types
        if (createdRoomTypeIds.length > 0) {
            await RoomTypes.deleteMany({ _id: { $in: createdRoomTypeIds } });
        }

        // Clean up test admins
        await Admin.deleteMany({
            email: { $in: [testStaffEmail, testAdminEmail, testSuperEmail] },
        });

        console.log("Database fixtures cleaned up successfully.");

        server.close();
        await mongoose.disconnect();
        console.log("Disconnected from MongoDB.\n");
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
