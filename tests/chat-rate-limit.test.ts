import "dotenv/config";
import dns from "dns";
try {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
} catch {
    // ignore DNS override errors
}

import http from "http";
import mongoose from "mongoose";
import { Server } from "socket.io";
import app, { corsOriginValidator } from "../src/app";
import initSocket from "../src/socket";
import Booking from "../src/models/booking";
import ChatConversation from "../src/models/chat-conversation";
import ChatMessage from "../src/models/chat-message";
import Room from "../src/models/room";
import RoomTypes from "../src/models/room-type";
import User from "../src/models/user";
import { generateToken } from "../src/utils/jwt";
import genId from "../src/utils/nanoid";
import { getEnv } from "../src/utils/env";

interface TestResult {
    name: string;
    passed: boolean;
    details: string;
}

const results: TestResult[] = [];

function record(name: string, passed: boolean, details: string) {
    results.push({ name, passed, details });
    console.log(`${passed ? "✅ PASS" : "❌ FAIL"} ${name}: ${details}`);
}

async function sendChat(
    baseUrl: string,
    token: string,
    conversationId: string,
    text: string,
    forwardedIp: string,
) {
    const res = await fetch(`${baseUrl}/chat/send`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
            "X-Forwarded-For": forwardedIp,
        },
        body: JSON.stringify({ conversationId, text }),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    return {
        status: res.status,
        retryAfter: res.headers.get("retry-after"),
        rateLimitLimit: res.headers.get("ratelimit-limit") || res.headers.get("x-ratelimit-limit"),
        data,
    };
}

async function runTests() {
    console.log("\n=======================================================");
    console.log("CHARLESTON API — CHAT RATE LIMIT VERIFICATION SUITE");
    console.log("=======================================================\n");

    await mongoose.connect(getEnv("MONGODB_URI"));

    const server = http.createServer(app);
    const io = new Server(server, {
        cors: {
            origin: corsOriginValidator,
            methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
            credentials: true,
        },
    });
    initSocket(io);

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as any).port;
    const baseUrl = `http://localhost:${port}/api/v1`;

    const ts = Date.now();
    const createdUserIds: string[] = [];
    const createdBookingIds: string[] = [];
    let createdRoomTypeId: string | null = null;
    let createdRoomId: string | null = null;

    try {
        const roomType = await RoomTypes.create({
            name: `Rate Limit Suite ${ts}`,
            slug: `rate-limit-suite-${ts}`,
            description: "Temporary room type for rate-limit verification",
            basePrice: 50000,
            maxGuests: 2,
            roomSize: "40 sqm",
            bedType: "King",
            totalRooms: 2,
            unitCount: 2,
            status: "active",
            bookingAvailability: "available",
        });
        createdRoomTypeId = roomType._id.toString();

        const room = await Room.create({
            roomTypeId: roomType._id,
            roomNumber: `RL-${ts.toString().slice(-4)}`,
            roomCode: `RL${ts.toString().slice(-4)}`,
            floor: "1",
            status: "active",
            isAvailable: true,
        });
        createdRoomId = room._id.toString();

        const guestA = await User.create({
            userId: `RLU1${genId(6)}`,
            fullName: "Rate Limit Guest A",
            email: `rl-guest-a-${ts}@test.local`,
            password: "TestPassword123!",
            emailVerified: true,
            role: "user",
        });
        const guestB = await User.create({
            userId: `RLU2${genId(6)}`,
            fullName: "Rate Limit Guest B",
            email: `rl-guest-b-${ts}@test.local`,
            password: "TestPassword123!",
            emailVerified: true,
            role: "user",
        });
        createdUserIds.push(guestA._id.toString(), guestB._id.toString());

        const tokenA = generateToken({ id: guestA._id.toString(), role: "user" });
        const tokenB = generateToken({ id: guestB._id.toString(), role: "user" });

        const bookingA = await Booking.create({
            userId: guestA._id,
            roomTypeId: roomType._id,
            roomId: room._id,
            checkInDate: new Date(),
            checkOutDate: new Date(Date.now() + 86400000),
            numberOfGuests: 1,
            totalNights: 1,
            basePrice: 50000,
            pricePerNight: 50000,
            amount: 50000,
            status: "checked-in",
            bookingType: "automatic",
        });
        const bookingB = await Booking.create({
            userId: guestB._id,
            roomTypeId: roomType._id,
            roomId: room._id,
            checkInDate: new Date(),
            checkOutDate: new Date(Date.now() + 86400000),
            numberOfGuests: 1,
            totalNights: 1,
            basePrice: 50000,
            pricePerNight: 50000,
            amount: 50000,
            status: "checked-in",
            bookingType: "automatic",
        });
        createdBookingIds.push(bookingA._id.toString(), bookingB._id.toString());

        const convA = await ChatConversation.create({
            bookingId: bookingA._id,
            guestId: guestA._id,
        });
        const convB = await ChatConversation.create({
            bookingId: bookingB._id,
            guestId: guestB._id,
        });

        const sharedHotelIp = "203.0.113.50";

        // 1. Normal consecutive messages + rapid burst (15 rapid messages)
        const burstResults = await Promise.all(
            Array.from({ length: 15 }, (_, i) =>
                sendChat(baseUrl, tokenA, convA._id.toString(), `Burst msg ${i + 1}`, sharedHotelIp),
            ),
        );
        const allBurstOk = burstResults.every((r) => r.status === 201);
        record(
            "1-2. Normal & rapid burst (15 msgs) allowed",
            allBurstOk,
            `statuses=${burstResults.map((r) => r.status).join(",")}`,
        );

        // 3. Sustained requests exceeding per-user chat limit (30/min): send 16 more (15 + 16 = 31)
        const extraResults = [];
        for (let i = 16; i <= 31; i++) {
            extraResults.push(
                await sendChat(baseUrl, tokenA, convA._id.toString(), `Msg ${i}`, sharedHotelIp),
            );
        }
        const first30Ok = extraResults.slice(0, 15).every((r) => r.status === 201);
        const msg31 = extraResults[15];
        const limited429 =
            msg31.status === 429 &&
            Boolean(msg31.retryAfter) &&
            Number(msg31.retryAfter) > 0 &&
            Number(msg31.retryAfter) <= 60;
        record(
            "3. Sustained burst > 30/min returns 429 with Retry-After",
            first30Ok && limited429,
            `30th=${extraResults[14]?.status}, 31st=${msg31.status}, retryAfter=${msg31.retryAfter}, body=${JSON.stringify(msg31.data)}`,
        );

        // 4-5. Different authenticated user sharing the same public IP is NOT blocked
        const guestBRes = await sendChat(
            baseUrl,
            tokenB,
            convB._id.toString(),
            "Hello from Guest B on same Wi-Fi IP",
            sharedHotelIp,
        );
        record(
            "4-5. Second user on same public IP keeps independent chat quota",
            guestBRes.status === 201,
            `status=${guestBRes.status}`,
        );

        // 6. Global rate limiter (200 / 15 min per IP) still enforces per-IP behind trust proxy
        const globalTestIp = "203.0.113.99";
        let global429Hit = false;
        let globalRetryAfter: string | null = null;
        for (let i = 1; i <= 201; i++) {
            const res = await fetch(`${baseUrl.replace("/api/v1", "")}/`, {
                headers: { "X-Forwarded-For": globalTestIp },
            });
            if (res.status === 429) {
                global429Hit = true;
                globalRetryAfter = res.headers.get("retry-after");
                break;
            }
        }
        record(
            "6. Global IP limiter (200/15min) still enforces behind trust proxy",
            global429Hit && Boolean(globalRetryAfter),
            `hit429=${global429Hit}, retryAfter=${globalRetryAfter}`,
        );
    } finally {
        if (createdBookingIds.length > 0) {
            const convs = await ChatConversation.find({
                bookingId: { $in: createdBookingIds },
            });
            const convIds = convs.map((c) => c._id);
            if (convIds.length > 0) {
                await ChatMessage.deleteMany({ conversationId: { $in: convIds } });
                await ChatConversation.deleteMany({ _id: { $in: convIds } });
            }
            await Booking.deleteMany({ _id: { $in: createdBookingIds } });
        }
        if (createdRoomId) await Room.deleteOne({ _id: createdRoomId });
        if (createdRoomTypeId) await RoomTypes.deleteOne({ _id: createdRoomTypeId });
        if (createdUserIds.length > 0) {
            await User.deleteMany({ _id: { $in: createdUserIds } });
        }
        io.close();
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
