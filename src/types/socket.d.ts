import { Server, Socket } from "socket.io";
import { DefaultEventsMap } from "socket.io/dist/typed-events";

export type SocketFunctionType<T = unknown> = (
    data: T,
    socket: Socket<DefaultEventsMap>,
    io: Server<DefaultEventsMap>,
) => void;

