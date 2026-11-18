import jwt from "jsonwebtoken";
import { Request, Response, NextFunction } from "express";
import { getEnv } from "#src/utils/env";
import User from "#src/models/user";
import Admin from "#src/models/admin";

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

export async function requireAnyAuthRoleValidation(
    req: Request,
    res: Response,
    next: NextFunction
) {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({ message: "No token provided" });
        }

        const token = authHeader.split(" ")[1];

        let decoded: any = null;

        // Try USER secret first
        try {
            decoded = jwt.verify(token, getEnv("JWT_SECRET"));
            const user = await User.findById(decoded.id)
                .populate("avatarUploadId")
                .select("-password");

            if (user) {
                req.user = user.toObject({ getters: true });
                return next();
            }
        } catch {}

        // Try ADMIN secret next
        try {
            decoded = jwt.verify(token, getEnv("ADMIN_JWT_SECRET"));
            const admin = await Admin.findById(decoded.id)
                .select("-password")
                .populate({
                    path: "addedBy",
                    select: "fullName role userId _id",
                });

            if (admin) {
                if (admin.status !== "active") {
                    return res.status(403).json({
                        message: "Admin account inactive",
                    });
                }
                req.admin = admin.toObject({ getters: true });
                return next();
            }
        } catch {}

        return res.status(401).json({
            message: "Invalid or expired token",
        });
    } catch (err) {
        return res.status(401).json({ message: "Auth failed" });
    }
}

export async function optionalAuthValidation(
    req: Request,
    res: Response,
    next: NextFunction
) {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return next();
        }

        const token = authHeader.split(" ")[1];
        if (!token) return next();

        // Try USER secret
        try {
            const decoded: any = jwt.verify(token, getEnv("JWT_SECRET"));
            const user = await User.findById(decoded.id)
                .populate("avatarUploadId")
                .select("-password");

            if (user) {
                req.user = user.toObject({ getters: true });
                return next();
            }
        } catch {}

        // Try ADMIN secret
        try {
            const decoded: any = jwt.verify(token, getEnv("ADMIN_JWT_SECRET"));
            const admin = await Admin.findById(decoded.id)
                .select("-password");

            if (admin && admin.status === "active") {
                req.admin = admin.toObject({ getters: true });
                return next();
            }
        } catch {}

        return next();
    } catch {
        return next();
    }
}

export async function requireAuthValidation(
    req: Request,
    res: Response,
    next: NextFunction
) {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith("Bearer "))
            return res.status(401).json({ message: "No token provided" });

        const token = authHeader.split(" ")[1];
        const decoded = jwt.verify(token, getEnv("JWT_SECRET")) as {
            id: string;
        };

        const user = await User.findById(decoded.id)
            .populate("avatarUploadId")
            .populate([
                { path: "kycStatus.documentPhoto" },
                { path: "kycStatus.selfiePhoto" },
            ])
            .select("-password");
        if (!user) return res.status(404).json({ message: "User not found" });

        (req as any).user = user.toObject({ getters: true });
        next();
    } catch {
        return res.status(401).json({ message: "Invalid or expired token" });
    }
}

export async function requireAdminAuthValidation(
    req: Request,
    res: Response,
    next: NextFunction
) {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer "))
            return res.status(401).json({ message: "No token provided" });

        const token = authHeader.split(" ")[1];
        const decoded = jwt.verify(token, getEnv("ADMIN_JWT_SECRET")) as {
            id: string;
        };

        const admin = await Admin.findById(decoded.id)
            .select("-password")
            .populate({
                path: "addedBy",
                select: "fullName role userId _id", // <<–– return only the needed fields
            });

        if (!admin) return res.status(404).json({ message: "Admin not found" });

        if (admin.status !== "active")
            return res.status(403).json({ message: "Admin account inactive" });

        (req as any).admin = admin.toObject({ getters: true });
        next();
    } catch (err) {
        return res.status(401).json({ message: "Invalid or expired token" });
    }
}

export enum AdminRole {
    STAFF = "staff",
    ADMIN = "admin",
    SUPER_ADMIN = "super-admin",
}

export function requireRole(...allowedRoles: string[]) {
    // Normalize allowed roles ("super admin" -> "super-admin")
    const normalizedAllowed = allowedRoles.map((r) =>
        r === "super admin" ? "super-admin" : r
    );

    return (req: Request, res: Response, next: NextFunction) => {
        const admin = (req as any).admin;

        if (!admin)
            return res.status(401).json({ message: "Not authenticated" });

        const adminRole =
            admin.role === "super admin" ? "super-admin" : admin.role;

        if (!normalizedAllowed.includes(adminRole))
            return res.status(403).json({
                message: `You do not have permission for this action. Role:${admin.role}`,
            });

        next();
    };
}
