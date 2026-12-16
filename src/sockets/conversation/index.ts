import { Types } from "mongoose";
import ChatConversation from "#src/models/chat-conversation";
import {
    canActorAccessConversation,
    ChatActor,
    persistAndBroadcastMessage,
} from "#src/controller/chat/service";
import { SocketFunctionType } from "#src/types/socket";

type TypeAck = (res: {
    ok: boolean;
    message?: string;
    messageData?: unknown;
}) => void;

export const handleJoinConversation: SocketFunctionType<{
    payload: unknown;
    ack?: TypeAck;
    actor: ChatActor;
}> = async (e, socket, io) => {
    const { payload, ack, actor } = e;

    try {
        const conversationId =
            typeof payload === "string"
                ? payload
                : (payload as { conversationId?: string })?.conversationId;

        if (!conversationId || !Types.ObjectId.isValid(conversationId)) {
            ack?.({ ok: false, message: "Invalid conversationId" });
            socket.emit("chatError", { message: "Invalid conversationId" });
            return;
        }

        const conversation =
            await ChatConversation.findById(conversationId).select("guestId");
        if (!conversation) {
            ack?.({ ok: false, message: "Conversation not found" });
            socket.emit("chatError", { message: "Conversation not found" });
            return;
        }

        if (!canActorAccessConversation(actor, conversation)) {
            ack?.({ ok: false, message: "Forbidden" });
            socket.emit("chatError", { message: "Forbidden" });
            return;
        }

        await socket.join(`conversation:${conversationId}`);
        ack?.({ ok: true });
    } catch {
        ack?.({ ok: false, message: "Unable to join conversation" });
        socket.emit("chatError", { message: "Unable to join conversation" });
    }
};

export const sendMessage: SocketFunctionType<{
    payload: unknown;
    ack?: TypeAck;
    actor: ChatActor;
}> = async (e, socket, io) => {
    const { payload, ack, actor } = e;

    try {
        const body = (payload || {}) as {
            conversationId?: string;
            roomId?: string;
            text?: string;
            message?: string;
            attachments?: unknown[];
        };
        const result = await persistAndBroadcastMessage(actor, {
            conversationId: body.conversationId || body.roomId || "",
            text: body.text ?? body.message,
            attachments: body.attachments,
        });
        if ("error" in result) {
            ack?.({ ok: false, message: result.error });
            socket.emit("chatError", { message: result.error });
            return;
        }
        ack?.({ ok: true, messageData: result.messageData });
    } catch {
        ack?.({ ok: false, message: "Failed to send message" });
        socket.emit("chatError", {
            message: "Failed to send message",
        });
    }
};

export const handleLeaveConversation: SocketFunctionType<{
    payload: unknown;
    ack?: TypeAck;
}> = async (e, socket) => {
    const { payload, ack } = e;
    const conversationId =
        typeof payload === "string"
            ? payload
            : (payload as { conversationId?: string })?.conversationId;
    if (conversationId && Types.ObjectId.isValid(conversationId)) {
        await socket.leave(`conversation:${conversationId}`);
        ack?.({ ok: true });
        return;
    }
    ack?.({ ok: false, message: "Invalid conversationId" });
};
