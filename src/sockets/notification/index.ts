import { SocketFunctionType } from "#src/types/socket";

// SEND NOTIFICATION TO EVERYONE ON THE FRONTEND!
export const sendNotification: SocketFunctionType = (data, _socket, io) => {
    console.log("Notification received:", data);
    io.emit("receiveNotification", data);
};

// SEND NOTIFICATION TO EVERYONE BUT YOURSELF ON THE FRONTEND!
export const notifyEveryOne: SocketFunctionType = (data, socket, io) => {
    console.log("Notification received:", data, socket, io);
    socket.broadcast.emit("receiveNotification", data);
};

// JOINING A ROOM AND CHATTING
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const joinRoom: SocketFunctionType = (data, socket, _io) => {
    console.log("Joining room:", data);
    const room = data as string;
    socket.join(room);
};

// SEND MESSAGE TO PEOPLE IN THAT ROOM
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const sendMessage: SocketFunctionType = (data, socket, _io) => {
    console.log("Sending message:", data);
    const room = data as { roomId: string; message: string };
    socket.to(room.roomId).emit("receiveMessage", data);
};

