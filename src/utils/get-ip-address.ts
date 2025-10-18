import { Request } from "express";

export default function getIpAddress(req: Request) {
    let ipAddress = req.headers["x-forwarded-for"] || req.socket.remoteAddress;
    if (
        ipAddress &&
        typeof ipAddress == "string" &&
        ipAddress.substr(0, 7) == "::ffff:"
    )
        ipAddress = ipAddress.substr(7);

    return ipAddress;
}
