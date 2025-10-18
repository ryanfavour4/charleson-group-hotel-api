import { Server } from "socket.io";
import { DefaultEventsMap } from "socket.io/dist/typed-events";
import {
    joinRoom,
    notifyEveryOne,
    sendMessage,
    sendNotification,
} from "./sockets/notification";

export default function initSocket(io: Server<DefaultEventsMap>) {
    io.on("connection", (socket) => {
        console.log("A user connected:", socket.id);

        socket.on("sendNotification", (e) => sendNotification(e, socket, io));
        socket.on("notifyEveryOne", (e) => notifyEveryOne(e, socket, io));
        socket.on("joinRoom", (e) => joinRoom(e, socket, io));
        socket.on("sendMessage", (e) => sendMessage(e, socket, io));

        // Handle disconnection
        socket.on("disconnect", () => {
            console.log(`User disconnected`);
        });
    });
}
