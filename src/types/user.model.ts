import { Document } from "mongoose";

export interface Wallet {
    bonus: number;
}

export interface KycStatus {
    status?: "pending" | "approved" | "rejected";
    fullName?: string;
    nationality?: string;
    documentType?: string;
    documentNumber?: string;
    documentPhoto?: string;
    selfiePhoto?: string;
    updatedAt?: Date;
    reviewedBy?: string;
    rejectedReason?: string;
}

export interface IUser extends Document {
    email: string;
    userId: string;
    // new fields
    gender: string;
    dateOfBirth: Date;
    address: string;
    postalCode: string;
    //
    password?: string;
    fullName: string;
    finalAvatar?: string;
    avatar?: string;
    avatarUploadId?: string;
    isActive: boolean;
    country?: string;
    emailVerified: boolean;
    kycStatus: KycStatus;
    phone: string;
    googleId?: string;
    referredBy?: string;
    referralCount: number;
    wallet: Wallet;
    verifyToken?: string;
    verifyTokenExpiry?: Date;
    resetCode?: string;
    resetCodeExpires?: Date;
    lastLogin: Date;
    lastLoginIp: string;
    role?: "user" | "staff" | "admin"; // <-- add this
    // _id: string;
    // createdAt: Date;
    // updatedAt: Date;
}
