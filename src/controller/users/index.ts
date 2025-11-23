import User from "#src/models/user";
import { NextFunction, Request, Response } from "express";
import { Types } from "mongoose";

export const getAllUsers = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        // 1. Efficiently exclude password using .select()
        // 2. Use .lean() to get plain JavaScript objects for performance
        const users = await User.find()
            .populate("avatarUploadId")
            .select("-password")
            .lean(); // 'users' is now an array of plain JS objects without the 'password' field

        // 3. Use 200 OK status code for successful GET requests
        res.status(200).json({
            // Consider a more informative message
            message: "Users retrieved successfully",
            users: users,
        });
    } catch (error) {
        // Error handling remains correct
        next(error);
    }
};

export const getUserById = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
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
