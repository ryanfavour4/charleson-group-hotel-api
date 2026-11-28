import { Document, Types } from "mongoose";

export interface IAdmin extends Document {
    email: string;
    userId: string;
    password?: string;
    fullName: string;
    avatar?: Types.ObjectId;
    country?: string;
    emailVerified: boolean;
    phone: string;
    addedBy?: string;
    verifyToken?: string;
    verifyTokenExpiry?: Date;
    resetCode?: string;
    resetCodeExpires?: Date;
    lastLogin: Date;
    lastLoginIp: string;
    status?: "active" | "suspended" | "inactive";
    role?: "staff" | "admin" | "super-admin"; // <-- add this
    isFirstAdmin?: boolean;
    // _id: string;
    // createdAt: Date;
    // updatedAt: Date;
}
