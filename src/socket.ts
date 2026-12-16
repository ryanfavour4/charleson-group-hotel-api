import jwt from "jsonwebtoken";
import { Server, Socket } from "socket.io";
import { DefaultEventsMap } from "socket.io/dist/typed-events";
import Admin from "#src/models/admin";
import User from "#src/models/user";
import { getEnv } from "#src/utils/env";
import { ChatActor } from "#src/controller/chat/service";
import {
    handleJoinConversation,
    handleLeaveConversation,
    sendMessage,
} from "./sockets/conversation";

let ioInstance: Server<DefaultEventsMap> | null = null;

export function getIO(): Server<DefaultEventsMap> | null {
    return ioInstance;
}

export function setIO(io: Server<DefaultEventsMap> | null): void {
    ioInstance = io;
}

export async function authenticateSocketToken(
    rawToken?: string,
): Promise<ChatActor | null> {
    if (!rawToken || typeof rawToken !== "string") return null;
    const token = rawToken.startsWith("Bearer ")
        ? rawToken.slice(7).trim()
        : rawToken.trim();
    if (!token) return null;

    try {
        const decoded = jwt.verify(token, getEnv("JWT_SECRET")) as {
            id?: string;
        };
        if (decoded?.id) {
            const user = await User.findById(decoded.id).select("_id fullName");
            if (user) {
                return {
                    kind: "user",
                    id: String(user._id),
                    fullName: user.fullName || "Guest",
                };
            }
        }
    } catch {
        // Fall through to Admin JWT check
    }

    try {
        const decoded = jwt.verify(token, getEnv("ADMIN_JWT_SECRET")) as {
            id?: string;
        };
        if (decoded?.id) {
            const admin = await Admin.findById(decoded.id).select(
                "_id fullName role status",
            );
            if (admin && admin.status === "active") {
                return {
                    kind: "admin",
                    id: String(admin._id),
                    role: admin.role || "staff",
                    fullName: admin.fullName || "Hotel Staff",
                };
            }
        }
    } catch {
        // Invalid token
    }

    return null;
}

export default function initSocket(io: Server<DefaultEventsMap>) {
    ioInstance = io;

    io.use(async (socket, next) => {
        try {
            const token =
                (socket.handshake.auth?.token as string | undefined) ||
                (socket.handshake.headers?.authorization as string | undefined);
            const actor = await authenticateSocketToken(token);
            if (!actor) {
                return next(new Error("Unauthorized"));
            }
            socket.data.actor = actor;
            return next();
        } catch {
            return next(new Error("Unauthorized"));
        }
    });

    io.on("connection", (socket: Socket) => {
        const actor = socket.data.actor as ChatActor | undefined;
        if (!actor) {
            socket.disconnect(true);
            return;
        }

        if (actor.kind === "admin") {
            socket.join("staff:inbox");
        } else {
            socket.join(`user:${actor.id}`);
        }

        socket.on("joinConversation", (payload, ack) =>
            handleJoinConversation({ payload, ack, actor }, socket, io),
        );
        // Legacy alias restricted strictly to authorized conversation IDs
        socket.on("joinRoom", (payload, ack) =>
            handleJoinConversation({ payload, ack, actor }, socket, io),
        );

        socket.on("leaveConversation", (payload, ack) =>
            handleLeaveConversation({ payload, ack }, socket, io),
        );

        socket.on("sendMessage", (payload, ack) =>
            sendMessage({ payload, ack, actor }, socket, io),
        );

        // Handle disconnection
        socket.on("disconnect", () => {
            console.log(`User disconnected`);
        });
    });
}

