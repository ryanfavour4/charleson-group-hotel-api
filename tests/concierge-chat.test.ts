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
import { io as ioClient, Socket } from "socket.io-client";
import app, { corsOriginValidator } from "../src/app";
import initSocket from "../src/socket";
import Admin from "../src/models/admin";
import Booking from "../src/models/booking";
import ChatConversation from "../src/models/chat-conversation";
import ChatMessage from "../src/models/chat-message";
import Room from "../src/models/room";
import RoomTypes from "../src/models/room-type";
import User from "../src/models/user";
import { generateAdminToken, generateToken } from "../src/utils/jwt";
import genId from "../src/utils/nanoid";
import { getEnv } from "../src/utils/env";

interface TestResult {
    testNumber: number;
    title: string;
    passed: boolean;
    details: string;
}

const results: TestResult[] = [];

function recordResult(
    testNumber: number,
    title: string,
    passed: boolean,
    details: string,
) {
    results.push({ testNumber, title, passed, details });
    const icon = passed ? "✅ PASS" : "❌ FAIL";
    console.log(`${icon} [Test ${testNumber}] ${title}: ${details}`);
}

async function apiRequest(
    baseUrl: string,
    path: string,
    options: { method?: string; token?: string; body?: unknown } = {},
) {
    const headers: Record<string, string> = {
        "Content-Type": "application/json",
    };
    if (options.token) {
        headers.Authorization = `Bearer ${options.token}`;
    }
    const res = await fetch(`${baseUrl}${path}`, {
        method: options.method || "GET",
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    return { status: res.status, data };
}

function connectSocket(
    url: string,
    token?: string,
): Promise<{ socket: Socket; connected: boolean; error?: string }> {
    return new Promise((resolve) => {
        const socket = ioClient(url, {
            auth: token ? { token } : undefined,
            transports: ["websocket"],
            reconnection: false,
            timeout: 5000,
        });
        const timer = setTimeout(() => {
            socket.disconnect();
            resolve({ socket, connected: false, error: "timeout" });
        }, 5000);

        socket.on("connect", () => {
            clearTimeout(timer);
            resolve({ socket, connected: true });
        });

        socket.on("connect_error", (err) => {
            clearTimeout(timer);
            socket.disconnect();
            resolve({ socket, connected: false, error: err.message });
        });
    });
}

async function runTests() {
    console.log("\n=======================================================");
    console.log("CHARLESTON LUXURY HOTEL — CONCIERGE CHAT TEST SUITE");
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
    const serverOrigin = `http://localhost:${port}`;
    const baseUrl = `${serverOrigin}/api/v1`;

    const ts = Date.now();
    const createdUserIds: string[] = [];
    const createdAdminIds: string[] = [];
    const createdBookingIds: string[] = [];
    const createdConversationIds: string[] = [];

    try {
        const existingRoomType = await RoomTypes.findOne().lean();
        const existingRoom = await Room.findOne().lean();
        if (!existingRoomType || !existingRoom) {
            throw new Error("Requires at least 1 RoomType and 1 Room in DB for booking fixture");
        }

        const [guestA, guestB, additionalGuestUser] = await Promise.all([
            User.create({
                email: `chat-guest-a-${ts}@charleson.test`,
                userId: genId(),
                fullName: "Chat Guest A",
                password: "Password123!",
                emailVerified: true,
            }),
            User.create({
                email: `chat-guest-b-${ts}@charleson.test`,
                userId: genId(),
                fullName: "Chat Guest B",
                password: "Password123!",
                emailVerified: true,
            }),
            User.create({
                email: `chat-guest-add-${ts}@charleson.test`,
                userId: genId(),
                fullName: "Additional Companion",
                password: "Password123!",
                emailVerified: true,
            }),
        ]);
        createdUserIds.push(
            String(guestA._id),
            String(guestB._id),
            String(additionalGuestUser._id),
        );

        const [staffDoc, adminDoc, superAdminDoc] = await Promise.all([
            Admin.create({
                fullName: "Chat Test Staff",
                email: `chat-staff-${ts}@charleson.test`,
                userId: genId(),
                password: "Password123!",
                role: "staff",
                status: "active",
                emailVerified: true,
            }),
            Admin.create({
                fullName: "Chat Test Admin",
                email: `chat-admin-${ts}@charleson.test`,
                userId: genId(),
                password: "Password123!",
                role: "admin",
                status: "active",
                emailVerified: true,
            }),
            Admin.create({
                fullName: "Chat Test SuperAdmin",
                email: `chat-superadmin-${ts}@charleson.test`,
                userId: genId(),
                password: "Password123!",
                role: "super-admin",
                status: "active",
                emailVerified: true,
            }),
        ]);
        createdAdminIds.push(
            String(staffDoc._id),
            String(adminDoc._id),
            String(superAdminDoc._id),
        );

        const guestAToken = generateToken({ id: String(guestA._id) });
        const guestBToken = generateToken({ id: String(guestB._id) });
        const additionalGuestToken = generateToken({
            id: String(additionalGuestUser._id),
        });
        const staffToken = generateAdminToken({
            id: String(staffDoc._id),
            role: "staff",
        });
        const adminToken = generateAdminToken({
            id: String(adminDoc._id),
            role: "admin",
        });
        const superAdminToken = generateAdminToken({
            id: String(superAdminDoc._id),
            role: "super-admin",
        });

        const [bookingACheckedIn, bookingBCheckedIn, bookingAPending] =
            await Promise.all([
                Booking.create({
                    userId: guestA._id,
                    roomTypeId: existingRoomType._id,
                    roomId: existingRoom._id,
                    checkInDate: new Date(),
                    checkOutDate: new Date(Date.now() + 86400000),
                    totalNights: 1,
                    amount: 50000,
                    pricePerNight: 50000,
                    bookingType: "automatic",
                    status: "checked-in",
                    paymentStatus: "paid",
                    numberOfGuests: 2,
                    guests: [
                        {
                            firstName: "Additional",
                            lastName: "Companion",
                            email: additionalGuestUser.email,
                            phoneNumber: "+2348000000000",
                        },
                    ],
                }),
                Booking.create({
                    userId: guestB._id,
                    roomTypeId: existingRoomType._id,
                    roomId: existingRoom._id,
                    checkInDate: new Date(),
                    checkOutDate: new Date(Date.now() + 86400000),
                    totalNights: 1,
                    amount: 50000,
                    pricePerNight: 50000,
                    bookingType: "automatic",
                    status: "checked-in",
                    paymentStatus: "paid",
                    numberOfGuests: 1,
                }),
                Booking.create({
                    userId: guestA._id,
                    roomTypeId: existingRoomType._id,
                    roomId: existingRoom._id,
                    checkInDate: new Date(),
                    checkOutDate: new Date(Date.now() + 86400000),
                    totalNights: 1,
                    amount: 50000,
                    pricePerNight: 50000,
                    bookingType: "automatic",
                    status: "confirmed",
                    paymentStatus: "paid",
                    numberOfGuests: 1,
                }),
            ]);
        createdBookingIds.push(
            String(bookingACheckedIn._id),
            String(bookingBCheckedIn._id),
            String(bookingAPending._id),
        );

        // 1. Unauthenticated request rejected
        const unauthRes = await apiRequest(baseUrl, "/chat/conversation", {
            method: "POST",
            body: { bookingId: String(bookingACheckedIn._id) },
        });
        recordResult(
            1,
            "Unauthenticated conversation access rejected",
            unauthRes.status === 401,
            `HTTP ${unauthRes.status}`,
        );

        // 2. Non-checked-in booking cannot initiate new conversation
        const pendingRes = await apiRequest(baseUrl, "/chat/conversation", {
            method: "POST",
            token: guestAToken,
            body: { bookingId: String(bookingAPending._id) },
        });
        recordResult(
            2,
            "Confirmed (not checked-in) booking rejected",
            pendingRes.status === 400,
            `HTTP ${pendingRes.status} (${pendingRes.data.message})`,
        );

        // 3. Guest A can create conversation for own checked-in booking
        const createARes = await apiRequest(baseUrl, "/chat/conversation", {
            method: "POST",
            token: guestAToken,
            body: { bookingId: String(bookingACheckedIn._id) },
        });
        const convAId = createARes.data?.conversation?._id as string;
        if (convAId) createdConversationIds.push(convAId);
        recordResult(
            3,
            "Guest A creates conversation for own checked-in booking",
            createARes.status === 200 && Boolean(convAId),
            `HTTP ${createARes.status}, convId=${convAId}`,
        );

        // 4. Repeated & concurrent creation returns same conversation (1 per booking)
        const concurrent = await Promise.all([
            apiRequest(baseUrl, "/chat/conversation", {
                method: "POST",
                token: guestAToken,
                body: { bookingId: String(bookingACheckedIn._id) },
            }),
            apiRequest(baseUrl, "/chat/conversation", {
                method: "POST",
                token: staffToken,
                body: { bookingId: String(bookingACheckedIn._id) },
            }),
            apiRequest(baseUrl, "/chat/conversation", {
                method: "POST",
                token: adminToken,
                body: { bookingId: String(bookingACheckedIn._id) },
            }),
        ]);
        const countForA = await ChatConversation.countDocuments({
            bookingId: bookingACheckedIn._id,
        });
        const allSame = concurrent.every(
            (r) => r.status === 200 && r.data?.conversation?._id === convAId,
        );
        recordResult(
            4,
            "Repeated & concurrent requests yield one unique conversation",
            allSame && countForA === 1,
            `allSame=${allSame}, count=${countForA}`,
        );

        // 5. Guest B and additional guest in guests[] cannot create/access Booking A's chat
        const [guestBCreate, addGuestCreate, guestBRead, addGuestRead, guestBSend] =
            await Promise.all([
                apiRequest(baseUrl, "/chat/conversation", {
                    method: "POST",
                    token: guestBToken,
                    body: { bookingId: String(bookingACheckedIn._id) },
                }),
                apiRequest(baseUrl, "/chat/conversation", {
                    method: "POST",
                    token: additionalGuestToken,
                    body: { bookingId: String(bookingACheckedIn._id) },
                }),
                apiRequest(baseUrl, `/chat/messages?conversationId=${convAId}`, {
                    token: guestBToken,
                }),
                apiRequest(baseUrl, `/chat/messages?conversationId=${convAId}`, {
                    token: additionalGuestToken,
                }),
                apiRequest(baseUrl, "/chat/send", {
                    method: "POST",
                    token: guestBToken,
                    body: { conversationId: convAId, text: "Intruder" },
                }),
            ]);
        recordResult(
            5,
            "Guest B and guests[] companion blocked from Booking A chat",
            guestBCreate.status === 403 &&
                addGuestCreate.status === 403 &&
                guestBRead.status === 403 &&
                addGuestRead.status === 403 &&
                guestBSend.status === 403,
            `statuses=[${guestBCreate.status}, ${addGuestCreate.status}, ${guestBRead.status}, ${addGuestRead.status}, ${guestBSend.status}]`,
        );

        // 6. Staff, Admin, SuperAdmin can access Booking A's conversation
        const [staffRead, adminRead, superAdminRead] = await Promise.all([
            apiRequest(baseUrl, `/chat/messages?conversationId=${convAId}`, {
                token: staffToken,
            }),
            apiRequest(baseUrl, `/chat/messages?conversationId=${convAId}`, {
                token: adminToken,
            }),
            apiRequest(baseUrl, `/chat/messages?conversationId=${convAId}`, {
                token: superAdminToken,
            }),
        ]);
        recordResult(
            6,
            "Staff, Admin, and Super Admin can access conversation",
            staffRead.status === 200 &&
                adminRead.status === 200 &&
                superAdminRead.status === 200,
            `statuses=[${staffRead.status}, ${adminRead.status}, ${superAdminRead.status}]`,
        );

        // 7. Message validation (empty & attachments rejected) + spoofed sender ignored
        const [emptyMsg, attachMsg, validGuestMsg] = await Promise.all([
            apiRequest(baseUrl, "/chat/send", {
                method: "POST",
                token: guestAToken,
                body: { conversationId: convAId, text: "   " },
            }),
            apiRequest(baseUrl, "/chat/send", {
                method: "POST",
                token: guestAToken,
                body: {
                    conversationId: convAId,
                    text: "Hello",
                    attachments: [{ type: "image", uploadId: new mongoose.Types.ObjectId() }],
                },
            }),
            apiRequest(baseUrl, "/chat/send", {
                method: "POST",
                token: guestAToken,
                body: {
                    conversationId: convAId,
                    text: "Need extra towels",
                    senderId: String(guestB._id),
                    senderModel: "Admin",
                },
            }),
        ]);
        const sentSenderId =
            validGuestMsg.data?.messageData?.senderId?._id ||
            validGuestMsg.data?.messageData?.senderId;
        recordResult(
            7,
            "Validation rejects empty/attachments & derives sender from JWT",
            emptyMsg.status === 400 &&
                attachMsg.status === 400 &&
                validGuestMsg.status === 201 &&
                String(sentSenderId) === String(guestA._id) &&
                validGuestMsg.data?.messageData?.senderModel === "User",
            `statuses=[${emptyMsg.status}, ${attachMsg.status}, ${validGuestMsg.status}], sender=${sentSenderId}`,
        );

        // 8. Unread counts: Guest sent 1 -> Staff & Admin see 1 unread; Guest sees 0 unread
        const [guestList1, staffList1, adminList1] = await Promise.all([
            apiRequest(baseUrl, "/chat/conversations", { token: guestAToken }),
            apiRequest(baseUrl, "/chat/conversations", { token: staffToken }),
            apiRequest(baseUrl, "/chat/conversations", { token: adminToken }),
        ]);
        const guestUnread1 = guestList1.data?.conversations?.find(
            (c: any) => c._id === convAId,
        )?.unreadCount;
        const staffUnread1 = staffList1.data?.conversations?.find(
            (c: any) => c._id === convAId,
        )?.unreadCount;
        const adminUnread1 = adminList1.data?.conversations?.find(
            (c: any) => c._id === convAId,
        )?.unreadCount;
        recordResult(
            8,
            "Own message not unread for sender; unread for other participants",
            guestUnread1 === 0 && staffUnread1 === 1 && adminUnread1 === 1,
            `guest=${guestUnread1}, staff=${staffUnread1}, admin=${adminUnread1}`,
        );

        // 9. Staff reads conversation -> Staff unread=0, Admin unread remains 1!
        const staffMarkRead = await apiRequest(
            baseUrl,
            `/chat/conversations/${convAId}/read`,
            { method: "PATCH", token: staffToken },
        );
        const [staffList2, adminList2] = await Promise.all([
            apiRequest(baseUrl, "/chat/conversations", { token: staffToken }),
            apiRequest(baseUrl, "/chat/conversations", { token: adminToken }),
        ]);
        const staffUnread2 = staffList2.data?.conversations?.find(
            (c: any) => c._id === convAId,
        )?.unreadCount;
        const adminUnread2 = adminList2.data?.conversations?.find(
            (c: any) => c._id === convAId,
        )?.unreadCount;
        recordResult(
            9,
            "Reading updates only the authenticated staff member's read state",
            staffMarkRead.status === 200 && staffUnread2 === 0 && adminUnread2 === 1,
            `staffUnread=${staffUnread2}, adminUnread=${adminUnread2}`,
        );

        // 10. Socket.IO security & real-time delivery
        const unauthSock = await connectSocket(serverOrigin);
        const guestBSock = await connectSocket(serverOrigin, guestBToken);
        const guestASock = await connectSocket(serverOrigin, guestAToken);
        const staffSock = await connectSocket(serverOrigin, staffToken);

        const joinUnauthorizedRoom = await new Promise<{ ok: boolean }>((resolve) => {
            guestBSock.socket.emit(
                "joinConversation",
                { conversationId: convAId },
                (ack: { ok: boolean }) => resolve(ack),
            );
        });
        const joinArbitraryRoom = await new Promise<{ ok: boolean }>((resolve) => {
            guestASock.socket.emit("joinRoom", "arbitrary-room-123", (ack: { ok: boolean }) =>
                resolve(ack),
            );
        });
        const joinGuestA = await new Promise<{ ok: boolean }>((resolve) => {
            guestASock.socket.emit(
                "joinConversation",
                { conversationId: convAId },
                (ack: { ok: boolean }) => resolve(ack),
            );
        });
        const joinStaff = await new Promise<{ ok: boolean }>((resolve) => {
            staffSock.socket.emit(
                "joinConversation",
                { conversationId: convAId },
                (ack: { ok: boolean }) => resolve(ack),
            );
        });

        const receivedByGuestA = new Promise<any>((resolve) => {
            guestASock.socket.once("receiveMessage", (payload) => resolve(payload));
        });
        let leakedToGuestB = false;
        guestBSock.socket.on("receiveMessage", () => {
            leakedToGuestB = true;
        });

        const staffReplyRes = await apiRequest(baseUrl, "/chat/send", {
            method: "POST",
            token: staffToken,
            body: { conversationId: convAId, text: "Towels are on the way!" },
        });
        const guestAReceived = await Promise.race([
            receivedByGuestA,
            new Promise((r) => setTimeout(() => r(null), 2000)),
        ]);

        // Also test socket sendMessage cannot spoof senderId
        const socketSendAck = await new Promise<{ ok: boolean; messageData?: any }>((resolve) => {
            guestASock.socket.emit(
                "sendMessage",
                {
                    conversationId: convAId,
                    text: "Thank you via socket",
                    senderId: String(staffDoc._id),
                    senderModel: "Admin",
                },
                (ack: any) => resolve(ack),
            );
        });

        guestBSock.socket.disconnect();
        guestASock.socket.disconnect();
        staffSock.socket.disconnect();

        const sockMsgSender =
            socketSendAck?.messageData?.senderId?._id ||
            socketSendAck?.messageData?.senderId;

        recordResult(
            10,
            "Socket.IO rejects unauth/unauthorised rooms & delivers persisted messages",
            !unauthSock.connected &&
                guestBSock.connected &&
                !joinUnauthorizedRoom.ok &&
                !joinArbitraryRoom.ok &&
                joinGuestA.ok &&
                joinStaff.ok &&
                staffReplyRes.status === 201 &&
                guestAReceived?.text === "Towels are on the way!" &&
                !leakedToGuestB &&
                socketSendAck.ok &&
                String(sockMsgSender) === String(guestA._id),
            `unauth=${unauthSock.connected}, guestBJoin=${joinUnauthorizedRoom.ok}, arbJoin=${joinArbitraryRoom.ok}, received=${guestAReceived?.text}, leaked=${leakedToGuestB}, sockSender=${sockMsgSender}`,
        );

        // 11. Guest unread count reflects new staff reply (1) and clears on read
        await apiRequest(baseUrl, "/chat/send", {
            method: "POST",
            token: staffToken,
            body: { conversationId: convAId, text: "Anything else we can help with?" },
        });
        const guestListAfterReply = await apiRequest(baseUrl, "/chat/conversations", {
            token: guestAToken,
        });
        const guestUnreadAfterReply = guestListAfterReply.data?.conversations?.find(
            (c: any) => c._id === convAId,
        )?.unreadCount;
        await apiRequest(baseUrl, `/chat/conversations/${convAId}/read`, {
            method: "PATCH",
            token: guestAToken,
        });
        const guestListAfterRead = await apiRequest(baseUrl, "/chat/conversations", {
            token: guestAToken,
        });
        const guestUnreadAfterRead = guestListAfterRead.data?.conversations?.find(
            (c: any) => c._id === convAId,
        )?.unreadCount;
        recordResult(
            11,
            "Guest unread increments on staff reply and clears on read",
            guestUnreadAfterReply === 1 && guestUnreadAfterRead === 0,
            `beforeRead=${guestUnreadAfterReply}, afterRead=${guestUnreadAfterRead}`,
        );

        // 12. Lifecycle: Staff cannot close/reopen (403); Admin can close -> closed rejects send -> SuperAdmin reopens
        const staffClose = await apiRequest(
            baseUrl,
            `/chat/conversations/${convAId}/close`,
            { method: "PATCH", token: staffToken },
        );
        const adminClose = await apiRequest(
            baseUrl,
            `/chat/conversations/${convAId}/close`,
            { method: "PATCH", token: adminToken },
        );
        const sendWhileClosed = await apiRequest(baseUrl, "/chat/send", {
            method: "POST",
            token: guestAToken,
            body: { conversationId: convAId, text: "Still closed?" },
        });
        const staffReopen = await apiRequest(
            baseUrl,
            `/chat/conversations/${convAId}/reopen`,
            { method: "PATCH", token: staffToken },
        );
        const superAdminReopen = await apiRequest(
            baseUrl,
            `/chat/conversations/${convAId}/reopen`,
            { method: "PATCH", token: superAdminToken },
        );
        recordResult(
            12,
            "Only Admin/SuperAdmin can close & reopen; closed rejects new messages",
            staffClose.status === 403 &&
                adminClose.status === 200 &&
                sendWhileClosed.status === 400 &&
                staffReopen.status === 403 &&
                superAdminReopen.status === 200,
            `staffClose=${staffClose.status}, adminClose=${adminClose.status}, sendClosed=${sendWhileClosed.status}, staffReopen=${staffReopen.status}, superAdminReopen=${superAdminReopen.status}`,
        );

        // 13. Conversation history remains accessible after booking checkout
        await Booking.findByIdAndUpdate(bookingACheckedIn._id, {
            status: "checked-out",
        });
        const [postCheckoutConv, postCheckoutMsgs] = await Promise.all([
            apiRequest(baseUrl, "/chat/conversation", {
                method: "POST",
                token: guestAToken,
                body: { bookingId: String(bookingACheckedIn._id) },
            }),
            apiRequest(baseUrl, `/chat/messages?conversationId=${convAId}`, {
                token: guestAToken,
            }),
        ]);
        recordResult(
            13,
            "Conversation history remains accessible after checkout",
            postCheckoutConv.status === 200 &&
                postCheckoutMsgs.status === 200 &&
                (postCheckoutMsgs.data?.messages?.length || 0) >= 3,
            `convStatus=${postCheckoutConv.status}, msgCount=${postCheckoutMsgs.data?.messages?.length}`,
        );
    } finally {
        if (createdConversationIds.length > 0) {
            await ChatMessage.deleteMany({
                conversationId: { $in: createdConversationIds },
            });
            await ChatConversation.deleteMany({
                _id: { $in: createdConversationIds },
            });
        }
        if (createdBookingIds.length > 0) {
            await Booking.deleteMany({ _id: { $in: createdBookingIds } });
        }
        if (createdUserIds.length > 0) {
            await User.deleteMany({ _id: { $in: createdUserIds } });
        }
        if (createdAdminIds.length > 0) {
            await Admin.deleteMany({ _id: { $in: createdAdminIds } });
        }
        io.close();
        server.close();
        await mongoose.disconnect();
    }

    const passed = results.filter((r) => r.passed).length;
    const failed = results.filter((r) => !r.passed).length;
    console.log(`\nSummary: ${passed}/${results.length} passed, ${failed} failed.`);
    process.exit(failed > 0 ? 1 : 0);
}

runTests().catch((err) => {
    console.error("Test suite fatal error:", err);
    process.exit(1);
});
