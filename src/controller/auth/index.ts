import crypto from "crypto";
import bcrypt from "bcryptjs";
import User, { IUserDocument } from "#src/models/user";
import { IUser } from "#src/types/user.model";
import { getEnv } from "#src/utils/env";
import { generateToken } from "#src/utils/jwt";
import genId from "#src/utils/nanoid";
import { Request, RequestHandler, Response } from "express";
import {
    sendForgotPasswordEmail,
    sendVerificationEmail,
} from "#src/utils/mails";
import { encryptObject } from "#src/utils/crypt";
import { isDevEnv } from "#src/utils/isDev";
import mongoose from "mongoose";
import Upload from "#src/models/upload";

interface ISignupPayload {
    fullName: string;
    email?: string;
    password?: string;
    country?: string;
    referredBy?: string;
}

interface ISubmitKycPayload {
    fullName?: string;
    nationality?: string;
    documentNumber?: string;
    documentType: string;
    documentPhoto?: string;
    selfiePhoto?: string;
}

export const signup: RequestHandler<
    unknown,
    unknown,
    ISignupPayload,
    unknown
> = async (req, res, next) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { fullName, email, password, country, referredBy } = req?.body;

        const existingUser = await User.findOne({ email }).session(session);
        if (existingUser) {
            await session.abortTransaction();
            session.endSession();
            return res.status(409).json({ message: "Email already in use" });
        }

        // Validate referrer by custom userId (but do NOT mutate yet)
        let referrerUser: IUserDocument | null = null;
        if (referredBy) {
            referrerUser = await User.findOne({ userId: referredBy }).session(
                session
            );
            if (!referrerUser) {
                await session.abortTransaction();
                session.endSession();
                return res
                    .status(400)
                    .json({ message: "Invalid referral code" });
            }

            // prevent self-referral: frontend might pass same uid (unlikely but safe)
            // (we generate new userId below, so this is mostly defensive)
        }

        const verifyToken = crypto.randomBytes(32).toString("hex");
        const verifyTokenExpiry = new Date(Date.now() + 1000 * 60 * 60); // 1hr

        const newUser: Partial<IUser> = {
            googleId: "",
            email,
            password,
            fullName,
            userId: genId(),
            referredBy: referrerUser?.userId, // store the custom UID
            country,
            verifyToken,
            verifyTokenExpiry,
        };

        const userDoc = await User.create([newUser], { session });
        const user = userDoc[0];

        console.log("User Created");

        // If there is a referrer, increment referralCount in same transaction
        if (referrerUser) {
            await User.updateOne(
                { userId: referrerUser.userId },
                { $inc: { referralCount: 1 } },
                { session }
            );
        }

        // commit transaction
        await session.commitTransaction();
        session.endSession();

        // Send Verification Email
        const verifyLink = `${getEnv(
            "CLIENT_BASEURL"
        )}/verify-email?token=${verifyToken}`;

        await sendVerificationEmail(
            user.email,
            user.fullName || "User",
            verifyLink
        );

        const token = generateToken({
            id: user._id,
            email: user.email,
            fullName: user.fullName,
            userId: user.userId,
        });

        const plainUser = user.toObject();
        delete plainUser.password; // Don't leak password hash

        res.status(201).json({
            message: "User created successfully",
            user: {
                ...plainUser,
                token,
            },
        });
    } catch (error) {
        await session.abortTransaction().catch(() => {});
        session.endSession();
        next(error);
    }
};

export const verifyEmail: RequestHandler = async (
    req: Request,
    res: Response
) => {
    const token = req.query.token as string;

    if (!token) {
        return res
            .status(400)
            .json({ message: "Verification token is required" });
    }

    try {
        const user = await User.findOne({
            verifyToken: token,
            verifyTokenExpiry: { $gt: new Date() }, // not expired
        });

        if (!user) {
            return res
                .status(400)
                .json({ message: "Invalid or expired token" });
        }

        user.emailVerified = true;
        user.verifyToken = undefined;
        user.verifyTokenExpiry = undefined;
        await user.save();

        return res.status(200).json({ message: "Email verified successfully" });
    } catch (err) {
        return res.status(500).json({ message: "Server error" });
    }
};

export const resendVerification: RequestHandler = async (req, res) => {
    const { email } = req.body;

    if (!email) return res.status(400).json({ message: "Email is required" });

    const user = await User.findOne({ email });

    if (!user) return res.status(404).json({ message: "User not found" });

    if (user.emailVerified)
        return res.status(409).json({ message: "Email already verified" });

    const newToken = crypto.randomBytes(32).toString("hex");
    const newExpiry = new Date(Date.now() + 1000 * 60 * 60); // 1hr

    user.verifyToken = newToken;
    user.verifyTokenExpiry = newExpiry;
    await user.save();

    const verifyLink = `${getEnv(
        "CLIENT_BASEURL"
    )}/verify-email?token=${newToken}`;

    await sendVerificationEmail(
        user.email,
        user.fullName || "User",
        verifyLink
    );

    return res.status(200).json({ message: "Verification email resent" });
};

export const login: RequestHandler = async (req, res, next) => {
    try {
        const { email, password } = req.body;

        if (!email || !password)
            return res.status(422).json({
                message: "Email and password are required",
            });

        // Explicitly select password since it's excluded in schema
        const user = await User.findOne({ email })
            .populate("avatarUploadId")
            .select("+password");

        if (!user)
            return res.status(404).json({ message: "Invalid credentials" });

        const isMatch = await user.comparePassword(password);

        if (!isMatch)
            return res.status(401).json({
                message: "Invalid credentials please contact support",
            });

        // Generate token
        const token = generateToken({
            id: user._id,
            email: user.email,
            fullName: user.fullName,
            userId: user.userId,
        });

        // 🔒 Set cookie
        res.cookie("jwt", token, {
            httpOnly: true, // cannot be accessed via JS (more secure)
            secure: !isDevEnv(), // only over HTTPS in prod
            sameSite: "none", // allows cross-domain cookies (for your frontend)
            maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
        });

        // set lastLogin and lastLoginIp
        user.lastLogin = new Date();
        user.lastLoginIp = encryptObject({
            ip: req.ip || req.headers["x-forwarded-for"] || "Unknown",
        });
        await user.save();

        const plainUser = user.toObject() as Partial<IUser>;
        delete plainUser.password;
        delete plainUser.verifyToken; // don't expose encrypted IP
        delete plainUser.verifyTokenExpiry; // don't expose encrypted IP
        delete plainUser.lastLoginIp; // don't expose encrypted IP

        if (!user.emailVerified)
            return res.status(403).json({
                message: "Please verify your email before logging in",
                user: { ...plainUser },
            });

        return res.status(200).json({
            message: "Login successful",
            user: { ...plainUser, token },
        });
    } catch (error) {
        next(error);
    }
};

export const forgotPassword = async (req: Request, res: Response) => {
    const { email } = req.body;
    const user = await User.findOne({ email });
    if (!user) return res.status(404).json({ message: "User not found" });

    const code = crypto.randomInt(100000, 999999).toString(); // 6-digit OTP
    user.resetCode = code;
    user.resetCodeExpires = new Date(Date.now() + 15 * 60 * 1000); // 15 mins
    await user.save();

    await sendForgotPasswordEmail(user.email, code);

    res.json({ message: "Reset code sent to email" });
};

export const verifyResetCode = async (req: Request, res: Response) => {
    const { email, code } = req.body;
    const user = await User.findOne({ email });

    if (!user || user.resetCode !== code)
        return res.status(400).json({ message: "Invalid code" });

    if (user.resetCodeExpires && user.resetCodeExpires < new Date())
        return res.status(400).json({ message: "Code expired" });

    res.json({ message: "Code verified" });
};

export const resetPassword = async (req: Request, res: Response) => {
    const { email, code, newPassword } = req.body;
    const user = await User.findOne({ email });

    if (!user || user.resetCode !== code)
        return res.status(400).json({ message: "Invalid or expired code" });

    user.password = newPassword;
    user.resetCode = undefined;
    user.resetCodeExpires = undefined;
    await user.save();

    res.json({ message: "Password reset successful" });
};

export const changePassword: RequestHandler = async (req, res) => {
    const user = (req as any).user; // set by verifyToken middleware
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
        return res.status(400).json({
            message: "Current password and new password are required",
        });
    }

    if (newPassword.length < 8) {
        return res
            .status(400)
            .json({ message: "New password must be at least 8 characters" });
    }

    try {
        // `+password` because you probably excluded it in the schema
        const dbUser = await User.findById(user.id).select("+password");
        if (!dbUser) return res.status(404).json({ message: "User not found" });

        // Your model already has comparePassword()
        const isMatch = await dbUser.comparePassword(currentPassword);
        if (!isMatch) {
            return res
                .status(400)
                .json({ message: "Current password is incorrect" });
        }

        // Hash new password (same way you do in signup)
        // const salt = await bcrypt.genSalt(12);
        // dbUser.password = await bcrypt.hash(newPassword, salt);
        await dbUser.save();

        return res.json({ message: "Password changed successfully" });
    } catch (err) {
        console.error("[changePassword] error:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

export const getUserMe: RequestHandler = async (req: Request, res) => {
    return res.status(200).json({
        message: "User retrieved successfully",
        user: req.user,
    });
};

export const editProfile: RequestHandler = async (req, res, next) => {
    try {
        const userId = (req.user as any)?._id;
        if (!userId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        // Whitelisted editable fields
        const allowedUpdates: Record<string, boolean> = {
            fullName: true,
            country: true,
            gender: true,
            dateOfBirth: true,
            address: true,
            postalCode: true,
            phone: true,
            avatarUploadId: true,
            avatar: true,
        };

        const updates: any = {};

        // Only copy fields that exist AND are allowed
        Object.keys(req.body).forEach((key) => {
            if (allowedUpdates[key]) {
                updates[key] = req.body[key];
            }
        });

        // If no valid updates provided
        if (Object.keys(updates).length === 0) {
            return res.status(400).json({
                message: "No valid fields provided for update",
            });
        }

        // If avatarUploadId is passed, validate it
        if (updates.avatarUploadId) {
            if (!mongoose.isValidObjectId(updates.avatarUploadId)) {
                return res.status(400).json({
                    message: "Invalid avatar upload ID",
                });
            }

            const exists = await Upload.findById(updates.avatarUploadId);
            if (!exists) {
                return res.status(400).json({
                    message: "Uploaded avatar not found",
                });
            }

            updates.avatar = exists.url;
        }

        // Update and populate
        const updatedUser = await User.findByIdAndUpdate(
            userId,
            { $set: updates },
            { new: true }
        )
            .populate([{ path: "avatarUploadId" }])
            .lean();

        res.status(200).json({
            message: "Profile updated successfully",
            user: updatedUser,
        });
    } catch (error) {
        console.log("EDIT PROFILE ERROR:", error);
        next(error);
    }
};

export const submitKyc: RequestHandler<
    unknown,
    unknown,
    ISubmitKycPayload,
    unknown
> = async (req, res, next) => {
    try {
        const userId = (req.user as any)?._id; // from auth middleware
        if (!userId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const {
            fullName,
            nationality,
            documentType,
            documentNumber,
            documentPhoto,
            selfiePhoto,
        } = req.body;

        // --- VALIDATION ---
        if (
            !fullName ||
            !nationality ||
            !documentType ||
            !documentNumber ||
            !documentPhoto ||
            !selfiePhoto
        ) {
            return res.status(400).json({
                message: "Missing required fields",
            });
        }

        // --- VALIDATE UPLOAD IDS ---
        const uploadIds = [documentPhoto, selfiePhoto];
        const invalidIds = uploadIds.filter(
            (id) => !mongoose.isValidObjectId(id)
        );

        if (invalidIds.length > 0) {
            return res.status(400).json({
                message: "Invalid upload IDs",
                invalidIds,
            });
        }

        // Check existence in Upload collection
        const existingUploads = await Upload.find({ _id: { $in: uploadIds } });
        const existingIds = existingUploads.map((u: any) => u._id.toString());
        const invalidUploads = uploadIds.filter(
            (id) => !existingIds.includes(id)
        );

        if (invalidUploads.length > 0) {
            return res.status(400).json({
                message: "One or more upload IDs do not exist",
                validUploads: existingUploads,
                invalidUploads,
            });
        }

        // --- FETCH USER ---
        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        // --- UPDATE OR REPLACE KYC ---
        user.kycStatus = {
            ...user.kycStatus, // preserve previous data if needed
            status: "pending", // reset to pending on resubmit
            fullName,
            nationality,
            documentType,
            documentNumber,
            documentPhoto,
            selfiePhoto,
            updatedAt: new Date(),
        };

        await user.save();

        // Populate uploads for frontend convenience
        await user.populate([
            { path: "kycStatus.documentPhoto" },
            { path: "kycStatus.selfiePhoto" },
        ]);

        return res.status(200).json({
            message: "KYC submitted successfully",
            user,
        });
    } catch (error) {
        console.log("KYC SUBMISSION ERROR:", error);
        next(error);
    }
};

export const getMyReferrals: RequestHandler = async (req, res, next) => {
    try {
        const userId = (req.user as any)?.userId; // custom UID
        if (!userId) return res.status(401).json({ message: "Unauthorized" });

        const referrals = await User.find({ referredBy: userId });

        res.status(200).json({
            message: "Referrals fetched successfully",
            referrals,
            total: referrals.length,
        });
    } catch (error) {
        next(error);
    }
};
