import jwt from "jsonwebtoken";
import { Request, Response, NextFunction } from "express";
import { getEnv } from "#src/utils/env";

export const verifyToken = (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ message: "Unauthorized" });
    }

    const token = authHeader.split(" ")[1];

    try {
        const decoded = jwt.verify(token, getEnv("JWT_SECRET"));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (req as any).user = decoded;
        next();
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
    } catch (err) {
        return res.status(401).json({ message: "Invalid token" });
    }
};

export const validateSignup = (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    const { fullName, email, password } = req.body || {};

    const missingFields = [];
    if (!email) missingFields.push("email");
    if (!password) missingFields.push("password");
    if (!fullName) missingFields.push("fullName");

    if (missingFields.length > 0) {
        return res.status(422).json({
            message: `The following fields are required: ${missingFields.join(
                ", "
            )}`,
        });
    }

    next();
};
