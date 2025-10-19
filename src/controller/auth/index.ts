import crypto from "crypto";
import User from "#src/models/user";
import { IUser } from "#src/types/user.model";
import { getEnv } from "#src/utils/env";
import { generateToken } from "#src/utils/jwt";
import genId from "#src/utils/nanoid";
import { Request, RequestHandler, Response } from "express";
import sendVerificationEmail from "#src/utils/mails";

interface ISignupPayload {
    fullName: string;
    email?: string;
    password?: string;
    country?: string;
    referredBy?: string;
}

export const signup: RequestHandler<
    unknown,
    unknown,
    ISignupPayload,
    unknown
> = async (req, res, next) => {
    try {
        const { fullName, email, password, country, referredBy } = req?.body;

        const existingUser = await User.findOne({ email });
        if (existingUser)
            return res.status(409).json({ message: "Email already in use" });

        const verifyToken = crypto.randomBytes(32).toString("hex");
        const verifyTokenExpiry = new Date(Date.now() + 1000 * 60 * 60); // 1hr

        const newUser: Partial<IUser> = {
            googleId: "",
            email,
            password,
            fullName,
            userId: genId(),
            referredBy,
            country,
            verifyToken,
            verifyTokenExpiry,
        };
        const user = await User.create(newUser);
        console.log("User Created");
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
        next(error);
    }
};

export const verifyEmail: RequestHandler = async (
    req: Request,
    res: Response
) => {
    const token = req.query.token as string;
    console.log(req);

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
        return res.status(304).json({ message: "Email already verified" });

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
        const user = await User.findOne({ email }).select("+password");

        if (!user)
            return res.status(404).json({ message: "Invalid credentials" });

        const isMatch = await user.comparePassword(password);

        if (!isMatch)
            return res.status(401).json({ message: "Invalid credentials" });

        if (!user.emailVerified)
            return res.status(403).json({
                message: "Please verify your email before logging in",
            });

        // Generate token
        const token = generateToken({
            id: user._id,
            email: user.email,
            fullName: user.fullName,
            userId: user.userId,
        });

        const plainUser = user.toObject();
        delete plainUser.password;

        return res.status(200).json({
            message: "Login successful",
            user: { ...plainUser, token },
        });
    } catch (error) {
        next(error);
    }
};
