import { Server, Socket } from "socket.io";
import { DefaultEventsMap } from "socket.io/dist/typed-events";

export type SocketFunctionType = (
    data: unknown,
    socket: Socket<DefaultEventsMap>,
    io: Server<DefaultEventsMap>
) => void;

