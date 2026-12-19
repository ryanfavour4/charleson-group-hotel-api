import "dotenv/config";
import dns from "dns";
try {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
} catch {
    // ignore DNS override errors
}

import http from "http";
import { PassThrough } from "stream";
import mongoose from "mongoose";
import { Server } from "socket.io";
import { io as ioClient, Socket } from "socket.io-client";
import cloudinary from "../src/configs/cloudinary";
import app, { corsOriginValidator } from "../src/app";
import initSocket from "../src/socket";
import Admin from "../src/models/admin";
import Booking from "../src/models/booking";
import ChatConversation from "../src/models/chat-conversation";
import ChatMessage from "../src/models/chat-message";
import Room from "../src/models/room";
import RoomTypes from "../src/models/room-type";
import Upload from "../src/models/upload";
import User from "../src/models/user";
import { generateAdminToken, generateToken } from "../src/utils/jwt";
import genId from "../src/utils/nanoid";
import { getEnv } from "../src/utils/env";

// Minimal valid magic-byte payloads
const VALID_JPEG = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);
const VALID_PNG = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const VALID_WEBP = Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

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

function connectSocket(
    url: string,
    token: string,
): Promise<{ socket: Socket; connected: boolean }> {
    return new Promise((resolve) => {
        const socket = ioClient(url, {
            auth: { token },
            transports: ["websocket"],
            reconnection: false,
            timeout: 5000,
        });
        const timer = setTimeout(() => {
            socket.disconnect();
            resolve({ socket, connected: false });
        }, 5000);
        socket.on("connect", () => {
            clearTimeout(timer);
            resolve({ socket, connected: true });
        });
        socket.on("connect_error", () => {
            clearTimeout(timer);
            socket.disconnect();
            resolve({ socket, connected: false });
        });
    });
}

async function runTests() {
    console.log("\n=======================================================");
    console.log("CHARLESTON API — CHAT IMAGE UPLOADS TEST SUITE");
    console.log("=======================================================\n");

    let cloudinaryUploadCalls = 0;
    let cloudinaryDestroyCalls = 0;
    const origUploadStream = cloudinary.uploader.upload_stream.bind(cloudinary.uploader);
    const origDestroy = cloudinary.uploader.destroy.bind(cloudinary.uploader);

    // Stub Cloudinary network calls so tests verify our controller/service logic deterministically
    (cloudinary.uploader as any).upload_stream = (
        options: Record<string, unknown>,
        cb: (err: unknown, result?: unknown) => void,
    ) => {
        cloudinaryUploadCalls++;
        const stream = new PassThrough();
        const chunks: Buffer[] = [];
        stream.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        stream.on("finish", () => {
            const publicId = `${options.folder}/${options.public_id}`;
            cb(null, {
                secure_url: `https://res.cloudinary.com/demo/image/upload/${publicId}.jpg`,
                public_id: publicId,
                asset_id: options.asset_id || `asset_${cloudinaryUploadCalls}`,
                resource_type: "image",
            });
        });
        return stream;
    };
    (cloudinary.uploader as any).destroy = async () => {
        cloudinaryDestroyCalls++;
        return { result: "ok" };
    };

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
    const origin = `http://localhost:${port}`;
    const baseUrl = `${origin}/api/v1`;

    const ts = Date.now();
    const createdUserIds: string[] = [];
    const createdAdminIds: string[] = [];
    const createdBookingIds: string[] = [];
    let createdRoomTypeId: string | null = null;
    let createdRoomId: string | null = null;

    try {
        const roomType = await RoomTypes.create({
            name: `Chat Image Suite ${ts}`,
            slug: `chat-image-suite-${ts}`,
            description: "Temp room type for chat image tests",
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
            roomNumber: `CI-${ts.toString().slice(-4)}`,
            roomCode: `CI${ts.toString().slice(-4)}`,
            floor: "2",
            status: "active",
            isAvailable: true,
        });
        createdRoomId = room._id.toString();

        const guestA = await User.create({
            userId: `CIUA${genId(6)}`,
            fullName: "Chat Image Guest A",
            email: `ci-guest-a-${ts}@test.local`,
            password: "TestPassword123!",
            emailVerified: true,
            role: "user",
        });
        const guestB = await User.create({
            userId: `CIUB${genId(6)}`,
            fullName: "Chat Image Guest B",
            email: `ci-guest-b-${ts}@test.local`,
            password: "TestPassword123!",
            emailVerified: true,
            role: "user",
        });
        createdUserIds.push(guestA._id.toString(), guestB._id.toString());

        const staff = await Admin.create({
            userId: `CIST${genId(6)}`,
            fullName: "Chat Image Staff",
            email: `ci-staff-${ts}@test.local`,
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
        const convAId = convA._id.toString();
        const convBId = convB._id.toString();

        // Helper for multipart upload
        async function uploadChatImages(
            token: string,
            files: Array<{ buf: Buffer; name: string; mime: string }>,
            extraFields: Record<string, string> = {},
        ) {
            const form = new FormData();
            for (const [k, v] of Object.entries(extraFields)) {
                form.append(k, v);
            }
            for (const f of files) {
                form.append("files", new Blob([new Uint8Array(f.buf)], { type: f.mime }), f.name);
            }
            const res = await fetch(`${baseUrl}/upload/files`, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}` },
                body: form,
            });
            const data = (await res.json().catch(() => ({}))) as Record<string, any>;
            return { status: res.status, data };
        }

        // 1. Valid JPEG, PNG, WebP uploads (3 images)
        const validUploadRes = await uploadChatImages(
            tokenA,
            [
                { buf: VALID_JPEG, name: "a.jpg", mime: "image/jpeg" },
                { buf: VALID_PNG, name: "b.png", mime: "image/png" },
                { buf: VALID_WEBP, name: "c.webp", mime: "image/webp" },
            ],
            { type: "chat-image", conversationId: convAId },
        );
        const validUploadIds: string[] = (validUploadRes.data?.uploads || []).map(
            (u: any) => u._id,
        );
        record(
            1,
            "Valid JPEG/PNG/WebP chat-image uploads succeed",
            validUploadRes.status === 201 &&
                validUploadIds.length === 3 &&
                validUploadRes.data.uploads.every(
                    (u: any) => u.type === "chat-image" && u.conversationId === convAId,
                ),
            `status=${validUploadRes.status}, count=${validUploadIds.length}`,
        );

        // 2. Invalid format (spoofed JPEG MIME with plain text content)
        const beforeCalls2 = cloudinaryUploadCalls;
        const spoofedRes = await uploadChatImages(
            tokenA,
            [{ buf: Buffer.from("not-an-image"), name: "fake.jpg", mime: "image/jpeg" }],
            { type: "chat-image", conversationId: convAId },
        );
        record(
            2,
            "Spoofed/invalid image content rejected before Cloudinary",
            spoofedRes.status === 422 && cloudinaryUploadCalls === beforeCalls2,
            `status=${spoofedRes.status}, cloudinaryCallsDelta=${cloudinaryUploadCalls - beforeCalls2}`,
        );

        // 3. Exceeding 15 MB
        const beforeCalls3 = cloudinaryUploadCalls;
        const oversizedBuf = Buffer.alloc(15 * 1024 * 1024 + 10);
        VALID_JPEG.copy(oversizedBuf);
        const oversizedRes = await uploadChatImages(
            tokenA,
            [{ buf: oversizedBuf, name: "huge.jpg", mime: "image/jpeg" }],
            { type: "chat-image", conversationId: convAId },
        );
        record(
            3,
            "Image exceeding 15 MB rejected",
            oversizedRes.status === 422 && cloudinaryUploadCalls === beforeCalls3,
            `status=${oversizedRes.status}`,
        );

        // 4. More than 3 images
        const beforeCalls4 = cloudinaryUploadCalls;
        const fourFilesRes = await uploadChatImages(
            tokenA,
            [
                { buf: VALID_JPEG, name: "1.jpg", mime: "image/jpeg" },
                { buf: VALID_JPEG, name: "2.jpg", mime: "image/jpeg" },
                { buf: VALID_JPEG, name: "3.jpg", mime: "image/jpeg" },
                { buf: VALID_JPEG, name: "4.jpg", mime: "image/jpeg" },
            ],
            { type: "chat-image", conversationId: convAId },
        );
        record(
            4,
            "More than 3 images rejected",
            fourFilesRes.status === 400 && cloudinaryUploadCalls === beforeCalls4,
            `status=${fourFilesRes.status}`,
        );

        // 5. Unauthorised conversation upload (Guest B -> Conv A)
        const beforeCalls5 = cloudinaryUploadCalls;
        const unauthUpload = await uploadChatImages(
            tokenB,
            [{ buf: VALID_JPEG, name: "unauth.jpg", mime: "image/jpeg" }],
            { type: "chat-image", conversationId: convAId },
        );
        record(
            5,
            "Unauthorised conversation upload rejected before Cloudinary",
            unauthUpload.status === 403 && cloudinaryUploadCalls === beforeCalls5,
            `status=${unauthUpload.status}`,
        );

        // 6. Closed conversation upload rejected before Cloudinary
        await ChatConversation.findByIdAndUpdate(convBId, { isClosed: true });
        const beforeCalls6 = cloudinaryUploadCalls;
        const closedUpload = await uploadChatImages(
            tokenB,
            [{ buf: VALID_JPEG, name: "closed.jpg", mime: "image/jpeg" }],
            { type: "chat-image", conversationId: convBId },
        );
        record(
            6,
            "Closed conversation upload rejected before Cloudinary",
            closedUpload.status === 400 && cloudinaryUploadCalls === beforeCalls6,
            `status=${closedUpload.status}`,
        );
        await ChatConversation.findByIdAndUpdate(convBId, { isClosed: false });

        // 7. Ownership & cross-conversation & reuse validation
        const guestBAttachA = await fetch(`${baseUrl}/chat/send`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${tokenB}`,
            },
            body: JSON.stringify({
                conversationId: convBId,
                attachments: [validUploadIds[0]],
            }),
        });
        const guestAAttachToB = await fetch(`${baseUrl}/chat/send`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${tokenA}`,
            },
            body: JSON.stringify({
                conversationId: convBId,
                attachments: [validUploadIds[0]],
            }),
        });
        record(
            7,
            "Upload ownership and conversation binding enforced",
            guestBAttachA.status === 403 && guestAAttachToB.status === 403,
            `guestBAttachA=${guestBAttachA.status}, guestAAttachToB=${guestAAttachToB.status}`,
        );

        // Setup Socket.IO listener for Test 11
        const staffSock = await connectSocket(origin, staffToken);
        let receivedSocketMsg: any = null;
        if (staffSock.connected) {
            await new Promise<void>((resolve) => {
                staffSock.socket.emit("joinConversation", { conversationId: convAId }, () =>
                    resolve(),
                );
            });
            staffSock.socket.on("receiveMessage", (msg) => {
                receivedSocketMsg = msg;
            });
        }

        // 8. Image-only message (1 image) + reuse rejection
        const imgOnlyRes = await fetch(`${baseUrl}/chat/send`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${tokenA}`,
            },
            body: JSON.stringify({
                conversationId: convAId,
                attachments: [validUploadIds[0]],
            }),
        });
        const imgOnlyData = (await imgOnlyRes.json()) as Record<string, any>;
        const convAfterImgOnly = await ChatConversation.findById(convAId).lean();

        const reuseRes = await fetch(`${baseUrl}/chat/send`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${tokenA}`,
            },
            body: JSON.stringify({
                conversationId: convAId,
                attachments: [validUploadIds[0]],
            }),
        });
        record(
            8,
            "Image-only message sets preview 'Sent an image' & blocks reuse",
            imgOnlyRes.status === 201 &&
                convAfterImgOnly?.lastMessage === "Sent an image" &&
                reuseRes.status === 400,
            `send=${imgOnlyRes.status}, lastMessage=${convAfterImgOnly?.lastMessage}, reuse=${reuseRes.status}`,
        );

        // 9. Image message with caption (2 images)
        const captionedRes = await fetch(`${baseUrl}/chat/send`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${tokenA}`,
            },
            body: JSON.stringify({
                conversationId: convAId,
                text: "Here are the room photos",
                attachments: [validUploadIds[1], validUploadIds[2]],
            }),
        });
        const convAfterCaption = await ChatConversation.findById(convAId).lean();
        record(
            9,
            "Image message with caption preserves caption preview",
            captionedRes.status === 201 &&
                convAfterCaption?.lastMessage === "Here are the room photos",
            `status=${captionedRes.status}, lastMessage=${convAfterCaption?.lastMessage}`,
        );

        // 10. Text-only regression
        const textOnlyRes = await fetch(`${baseUrl}/chat/send`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${tokenA}`,
            },
            body: JSON.stringify({
                conversationId: convAId,
                text: "Plain text still works",
            }),
        });
        record(
            10,
            "Text-only message regression passes",
            textOnlyRes.status === 201,
            `status=${textOnlyRes.status}`,
        );

        // 11. Attachment population in history & Socket.IO
        await new Promise((r) => setTimeout(r, 300));
        const historyRes = await fetch(
            `${baseUrl}/chat/messages?conversationId=${convAId}`,
            { headers: { Authorization: `Bearer ${staffToken}` } },
        );
        const historyData = (await historyRes.json()) as Record<string, any>;
        const imgHistoryMsg = (historyData.messages || []).find(
            (m: any) => m._id === imgOnlyData?.messageData?._id,
        );
        const historyUrlPopulated = Boolean(
            imgHistoryMsg?.attachments?.[0]?.uploadId?.url,
        );
        const socketUrlPopulated = Boolean(
            receivedSocketMsg?.attachments?.[0]?.uploadId?.url ||
                imgOnlyData?.messageData?.attachments?.[0]?.uploadId?.url,
        );
        staffSock.socket.disconnect();
        record(
            11,
            "Attachments populated in history and Socket.IO broadcasts",
            historyRes.status === 200 && historyUrlPopulated && socketUrlPopulated,
            `historyUrl=${historyUrlPopulated}, socketOrSendUrl=${socketUrlPopulated}`,
        );

        // 12. Abandoned upload cleanup when message creation fails (conversation closed)
        const abandonedUploadRes = await uploadChatImages(
            tokenA,
            [{ buf: VALID_PNG, name: "abandoned.png", mime: "image/png" }],
            { type: "chat-image", conversationId: convAId },
        );
        const abandonedId = abandonedUploadRes.data?.uploads?.[0]?._id;
        await ChatConversation.findByIdAndUpdate(convAId, { isClosed: true });
        const beforeDestroy = cloudinaryDestroyCalls;
        const failedSendRes = await fetch(`${baseUrl}/chat/send`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${tokenA}`,
            },
            body: JSON.stringify({
                conversationId: convAId,
                attachments: [abandonedId],
            }),
        });
        const abandonedDocAfter = await Upload.findById(abandonedId);
        const existingUsedDocAfter = await Upload.findById(validUploadIds[0]);
        record(
            12,
            "Failed message send cleans up abandoned upload without touching existing uploads",
            failedSendRes.status === 400 &&
                !abandonedDocAfter &&
                cloudinaryDestroyCalls > beforeDestroy &&
                Boolean(existingUsedDocAfter),
            `failedSend=${failedSendRes.status}, abandonedDeleted=${!abandonedDocAfter}, existingPreserved=${Boolean(existingUsedDocAfter)}`,
        );

        // 13. Upload deletion policy: unauthorised user blocked (403), owner can delete attached image while message & caption remain intact
        const unauthDeleteRes = await fetch(
            `${baseUrl}/upload/files/delete/${validUploadIds[1]}`,
            {
                method: "DELETE",
                headers: { Authorization: `Bearer ${tokenB}` },
            },
        );
        const ownerDeleteRes = await fetch(
            `${baseUrl}/upload/files/delete/${validUploadIds[1]}`,
            {
                method: "DELETE",
                headers: { Authorization: `Bearer ${tokenA}` },
            },
        );
        const historyAfterDeleteRes = await fetch(
            `${baseUrl}/chat/messages?conversationId=${convAId}`,
            { headers: { Authorization: `Bearer ${staffToken}` } },
        );
        const historyAfterDeleteData = (await historyAfterDeleteRes.json()) as Record<
            string,
            any
        >;
        const captionedMsgAfterDelete = (historyAfterDeleteData.messages || []).find(
            (m: any) => m.text === "Here are the room photos",
        );
        record(
            13,
            "DELETE /upload/files/delete/:id enforces ownership & preserves message/caption after image deletion",
            unauthDeleteRes.status === 403 &&
                ownerDeleteRes.status === 200 &&
                Boolean(captionedMsgAfterDelete) &&
                captionedMsgAfterDelete.attachments?.[0]?.uploadId === null,
            `unauth=${unauthDeleteRes.status}, owner=${ownerDeleteRes.status}, msgKept=${Boolean(captionedMsgAfterDelete)}, deletedUploadNull=${captionedMsgAfterDelete?.attachments?.[0]?.uploadId === null}`,
        );
    } finally {
        (cloudinary.uploader as any).upload_stream = origUploadStream;
        (cloudinary.uploader as any).destroy = origDestroy;

        if (createdBookingIds.length > 0) {
            const convs = await ChatConversation.find({
                bookingId: { $in: createdBookingIds },
            });
            const convIds = convs.map((c) => c._id);
            if (convIds.length > 0) {
                await Upload.deleteMany({ conversationId: { $in: convIds } });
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
        if (createdAdminIds.length > 0) {
            await Admin.deleteMany({ _id: { $in: createdAdminIds } });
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
