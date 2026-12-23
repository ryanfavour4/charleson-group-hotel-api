import "dotenv/config";
import dns from "dns";
try {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
} catch {
    // ignore DNS override errors
}

import http from "http";
import mongoose from "mongoose";
import axios from "axios";
import app from "../src/app";
import { getOrCreateDefaultHotel } from "../src/controller/hotel";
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
    console.log("CHARLESTON API — WISHLIST TEST SUITE");
    console.log("=======================================================\n");

    const mongoUri = getEnv("MONGODB_URI");
    await mongoose.connect(mongoUri);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;

    const suffix = Date.now();
    let userA: any = null;
    let userB: any = null;
    let roomTypeActive: any = null;
    let roomTypeToDelete: any = null;

    try {
        const hotel = await getOrCreateDefaultHotel();

        userA = await User.create({
            email: `wishlist-test-a-${suffix}@example.com`,
            userId: `WL-A-${genId(6)}`,
            fullName: "Wishlist Tester A",
            emailVerified: true,
        });

        userB = await User.create({
            email: `wishlist-test-b-${suffix}@example.com`,
            userId: `WL-B-${genId(6)}`,
            fullName: "Wishlist Tester B",
            emailVerified: true,
        });

        roomTypeActive = await RoomTypes.create({
            name: `Wishlist Suite ${suffix}`,
            description: "Test suite for wishlist",
            bedType: "King",
            roomSize: "45 sqm",
            basePrice: 120000,
            totalRooms: 2,
            maxGuests: 2,
            hotelId: hotel._id,
            status: "active",
            likes: 0,
        });

        roomTypeToDelete = await RoomTypes.create({
            name: `Wishlist Temp Suite ${suffix}`,
            description: "Temporary room type to test deleted reference handling",
            bedType: "Queen",
            roomSize: "35 sqm",
            basePrice: 90000,
            totalRooms: 1,
            maxGuests: 2,
            hotelId: hotel._id,
            status: "active",
            likes: 0,
        });

        const tokenA = generateToken({ id: userA._id, email: userA.email });
        const tokenB = generateToken({ id: userB._id, email: userB.email });

        const client = axios.create({
            baseURL: baseUrl,
            validateStatus: () => true,
        });

        // Test 1: Unauthenticated request rejected
        const unauthRes = await client.get("/wishlist");
        record(
            1,
            "Unauthenticated GET /wishlist returns 401",
            unauthRes.status === 401,
            `status=${unauthRes.status}`,
        );

        // Test 2: Initial wishlist is empty
        const emptyRes = await client.get("/wishlist", {
            headers: { Authorization: `Bearer ${tokenA}` },
        });
        record(
            2,
            "Initial GET /wishlist returns empty array",
            emptyRes.status === 200 &&
                Array.isArray(emptyRes.data?.wishlist) &&
                emptyRes.data.wishlist.length === 0 &&
                emptyRes.data.count === 0,
            `status=${emptyRes.status}, count=${emptyRes.data?.count}`,
        );

        // Test 3: Invalid RoomType ID rejected
        const invalidIdRes = await client.post(
            "/wishlist/not-a-valid-object-id",
            {},
            { headers: { Authorization: `Bearer ${tokenA}` } },
        );
        record(
            3,
            "POST /wishlist with invalid ObjectId returns 400",
            invalidIdRes.status === 400,
            `status=${invalidIdRes.status}`,
        );

        // Test 4: Non-existent RoomType ID rejected
        const missingId = new mongoose.Types.ObjectId().toString();
        const missingRes = await client.post(
            `/wishlist/${missingId}`,
            {},
            { headers: { Authorization: `Bearer ${tokenA}` } },
        );
        record(
            4,
            "POST /wishlist with non-existent RoomType returns 404",
            missingRes.status === 404,
            `status=${missingRes.status}`,
        );

        // Test 5: Add RoomType to wishlist without modifying RoomType.likes
        const addRes = await client.post(
            `/wishlist/${roomTypeActive._id}`,
            {},
            { headers: { Authorization: `Bearer ${tokenA}` } },
        );
        const reloadedRoom = await RoomTypes.findById(roomTypeActive._id).lean();
        record(
            5,
            "POST /wishlist/:roomTypeId adds room and preserves RoomType.likes",
            addRes.status === 200 &&
                addRes.data?.count === 1 &&
                String(addRes.data?.wishlist?.[0]?._id) === String(roomTypeActive._id) &&
                reloadedRoom?.likes === 0,
            `status=${addRes.status}, count=${addRes.data?.count}, likes=${reloadedRoom?.likes}`,
        );

        // Test 6: Duplicate add is idempotent
        const dupRes = await client.post(
            `/wishlist/${roomTypeActive._id}`,
            {},
            { headers: { Authorization: `Bearer ${tokenA}` } },
        );
        record(
            6,
            "Duplicate POST /wishlist/:roomTypeId prevents duplicates",
            dupRes.status === 200 && dupRes.data?.count === 1,
            `status=${dupRes.status}, count=${dupRes.data?.count}`,
        );

        // Test 7: Ownership isolation between users
        const userBRes = await client.get("/wishlist", {
            headers: { Authorization: `Bearer ${tokenB}` },
        });
        record(
            7,
            "User B wishlist is isolated from User A",
            userBRes.status === 200 && userBRes.data?.count === 0,
            `status=${userBRes.status}, count=${userBRes.data?.count}`,
        );

        // Test 8: Deleted RoomType reference handled gracefully
        await client.post(
            `/wishlist/${roomTypeToDelete._id}`,
            {},
            { headers: { Authorization: `Bearer ${tokenA}` } },
        );
        await RoomTypes.findByIdAndDelete(roomTypeToDelete._id);
        roomTypeToDelete = null;

        const afterDeleteRes = await client.get("/wishlist", {
            headers: { Authorization: `Bearer ${tokenA}` },
        });
        record(
            8,
            "GET /wishlist filters out deleted RoomType references gracefully",
            afterDeleteRes.status === 200 &&
                afterDeleteRes.data?.count === 1 &&
                String(afterDeleteRes.data?.wishlist?.[0]?._id) ===
                    String(roomTypeActive._id),
            `status=${afterDeleteRes.status}, count=${afterDeleteRes.data?.count}`,
        );

        // Test 9: Remove RoomType from wishlist
        const removeRes = await client.delete(`/wishlist/${roomTypeActive._id}`, {
            headers: { Authorization: `Bearer ${tokenA}` },
        });
        record(
            9,
            "DELETE /wishlist/:roomTypeId removes room",
            removeRes.status === 200 && removeRes.data?.count === 0,
            `status=${removeRes.status}, count=${removeRes.data?.count}`,
        );
    } finally {
        if (userA?._id) await User.findByIdAndDelete(userA._id);
        if (userB?._id) await User.findByIdAndDelete(userB._id);
        if (roomTypeActive?._id) await RoomTypes.findByIdAndDelete(roomTypeActive._id);
        if (roomTypeToDelete?._id) await RoomTypes.findByIdAndDelete(roomTypeToDelete._id);
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await mongoose.disconnect();
    }

    const passedCount = results.filter((r) => r.passed).length;
    console.log(`\nSummary: ${passedCount}/${results.length} passed`);
    if (passedCount !== results.length) {
        process.exit(1);
    }
    process.exit(0);
}

runTests().catch((err) => {
    console.error("Test suite error:", err);
    process.exit(1);
});
