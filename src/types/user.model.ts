import { Document } from "mongoose";

export interface Wallet {
    bonus: number;
}

export interface KycStatus {
    status?: "pending" | "verified" | "rejected";
    fullname?: string;
    nationality?: string;
    documentType?: string;
    documentNumber?: string;
    documentUrl?: string;
    selfieUrl?: string;
    documentSelfieUrl?: string;
    submittedAt?: Date;
    verifiedAt?: Date;
}

export interface IUser extends Document {
    email: string;
    userId: string;
    password?: string;
    fullName: string;
    finalAvatar?: string;
    avatar?: string;
    avatarUploadId?: {
        url: string;
        publicId: string;
        assetId: string;
        type: string;
        resourceType: string;
        ownerId: string;
        _id: string;
        uploadedAt: string;
        createdAt: string;
        updatedAt: string;
        __v: number;
    };
    country?: string;
    emailVerified: boolean;
    kycStatus: KycStatus;
    phone: string;
    googleId?: string;
    referredBy?: string;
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
