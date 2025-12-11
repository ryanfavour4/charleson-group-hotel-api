import User from "#src/models/user";
import { NextFunction, Request, RequestHandler, Response } from "express";
import { Types } from "mongoose";

export const getAllUsers: RequestHandler = async (req, res, next) => {
    try {
        // Read page & limit from query string (strings by default)
        // If not provided, default page="1" and limit="50"
        let { page = "1", limit = "50" } = req.query;

        // Convert strings to numbers and ensure they are at least 1
        // parseInt("5", 10) -> 5
        // Math.max(value, 1) prevents page or limit being 0 or negative
        const pageNum = Math.max(parseInt(page as string, 10), 1);
        const limitNum = Math.max(parseInt(limit as string, 10), 1);

        // How many documents to skip before fetching this page:
        // page 1 -> skip 0
        // page 2 -> skip (2 - 1) * limit = limit
        const skip = (pageNum - 1) * limitNum;

        // Run two queries in parallel:
        // 1) find the page of users (apply skip + limit + sorting)
        // 2) count total documents for pagination metadata
        const [users, total] = await Promise.all([
            User.find()
                .select("-password") // remove password field
                .populate("avatarUploadId") // get the id of the uploaded avatar and store it
                .skip(skip) // skip first N docs
                .limit(limitNum) // take only `limitNum` docs
                .sort({ createdAt: -1 }) // newest first
                .lean(),
            User.countDocuments(), // total number of users in collection
        ]);

        return res.status(200).json({
            pagination: {
                page: pageNum, // current page number (1-based)
                limit: limitNum, // how many per page
                totalDbRecord: total, // total records in DB
                totalPages: Math.ceil(total / limitNum), // computed pages
            },
            message: "Users retrieved successfully",
            users, // the array of user docs for this page
        });
    } catch (error) {
        // Error handling remains correct
        next(error);
    }
};

export const getUserById: RequestHandler = async (req, res, next) => {
    const id = req.params.id as string;

    // --- Mongoose/API Improvement 1: Validate ID Format ---
    // If the ID isn't even a valid MongoDB ObjectId format, it's a Bad Request (400)
    if (!Types.ObjectId.isValid(id)) {
        return res.status(400).json({
            message: "Invalid user ID format.",
        });
    }

    try {
        const user = await User.findById(id)
            .populate("avatarUploadId")
            .select("-password")
            .lean(); // 'users' is now an array of plain JS objects without the 'password' field

        // --- Mongoose/API Improvement 2: Handle 404 Not Found ---
        if (!user) {
            return res.status(404).json({
                message: `User with ID ${id} not found.`,
            });
        }

        // 3. Use 200 OK status code for successful GET requests
        res.status(200).json({
            // Consider a more informative message
            message: "User retrieved successfully",
            user: user,
        });
    } catch (error) {
        // Error handling remains correct
        next(error);
    }
};

export const reviewKyc: RequestHandler = async (req, res, next) => {
    try {
        const adminId = (req.admin as any)?._id;
        if (!adminId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const { userId } = req.params;
        const { action, reason } = req.body;

        // Validate action
        if (!["approve", "reject"].includes(action)) {
            return res.status(400).json({
                message: "Invalid action. Must be 'approve' or 'reject'.",
            });
        }

        // If rejecting, require a reason
        if (action === "reject" && !reason) {
            return res.status(400).json({
                message: "Rejection reason is required.",
            });
        }

        const user = await User.findById(userId).populate([
            { path: "kycStatus.documentPhoto" },
            { path: "kycStatus.selfiePhoto" },
        ]);

        if (!user) {
            return res.status(404).json({
                message: "User not found",
            });
        }

        if (!user.kycStatus || !user.kycStatus.documentPhoto) {
            return res.status(400).json({
                message: "User has not submitted KYC",
            });
        }

        // Update KYC status based on action
        if (action === "approve") {
            user.kycStatus.status = "approved";
            user.kycStatus.reviewedBy = adminId;
            user.kycStatus.updatedAt = new Date();
            user.kycStatus.rejectedReason = undefined; // clear old rejection reason if any
        } else {
            // reject
            user.kycStatus.status = "rejected";
            user.kycStatus.reviewedBy = adminId;
            user.kycStatus.updatedAt = new Date();
            user.kycStatus.rejectedReason = reason;
        }

        await user.save();

        return res.status(200).json({
            message: `KYC ${action}ed successfully`,
            user,
        });
    } catch (error) {
        console.log("KYC REVIEW ERROR:", error);
        next(error);
    }
};

export const toggleUserStatus: RequestHandler = async (req, res, next) => {
    try {
        const adminId = (req.admin as any)?._id;
        if (!adminId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const { userId } = req.params;
        const { action } = req.body; // "disable" or "enable"

        // Validate ObjectId
        if (!Types.ObjectId.isValid(userId)) {
            return res.status(400).json({ message: "Invalid user ID" });
        }

        // Validate action
        if (!["disable", "enable"].includes(action)) {
            return res.status(400).json({
                message: "Invalid action. Must be 'disable' or 'enable'.",
            });
        }

        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        // Prevent disabling admins (if you want)
        if (user.role === "admin") {
            return res
                .status(403)
                .json({ message: "You cannot disable an admin account." });
        }

        // Perform action
        if (action === "disable") {
            user.isActive = false;
        } else {
            user.isActive = true;
        }

        await user.save();

        return res.status(200).json({
            message: `User successfully ${action}d`,
            user,
        });
    } catch (error) {
        next(error);
    }
};
