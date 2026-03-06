import { RequestHandler } from "express";
import { Types } from "mongoose";
import Review from "#src/models/review";

// ----------------------
// Create a Review
// ----------------------
export const createReview: RequestHandler = async (req, res, next) => {
    try {
        const userId = (req.user as any)?._id; // Get user from auth middleware
        const { roomTypeId, serviceId, rating, comment } = req.body;

        if (!userId) {
            return res
                .status(401)
                .json({ message: "Unauthorized. User must be logged in." });
        }

        // Validate rating
        if (rating < 1 || rating > 5) {
            return res
                .status(400)
                .json({ message: "Rating must be between 1 and 5." });
        }

        const review = await Review.create({
            userId,
            roomTypeId: roomTypeId || undefined,
            serviceId: serviceId || undefined,
            rating,
            comment,
        });

        return res.status(201).json({
            message: "Review created successfully",
            review,
        });
    } catch (error: any) {
        if (error.name === "ValidationError") {
            return res.status(400).json({ message: error.message });
        }
        next(error);
    }
};

// ----------------------
// Get Reviews (With dynamic filtering)
// ----------------------
export const getReviews: RequestHandler = async (req, res, next) => {
    try {
        const {
            roomTypeId,
            serviceId,
            userId,
            page = 1,
            limit = 50,
        } = req.query;

        // Build the query dynamically
        let query: any = {};

        if (roomTypeId && Types.ObjectId.isValid(roomTypeId as string)) {
            query.roomTypeId = roomTypeId;
        }
        if (serviceId && Types.ObjectId.isValid(serviceId as string)) {
            query.serviceId = serviceId;
        }
        if (userId && Types.ObjectId.isValid(userId as string)) {
            query.userId = userId;
        }

        const pageNum = Math.max(parseInt(page as string, 10), 1);
        const limitNum = Math.max(parseInt(limit as string, 10), 1);
        const skip = (pageNum - 1) * limitNum;

        // Fetch reviews and total count using the SAME query object
        const [reviews, total] = await Promise.all([
            Review.find(query)
                .populate("userId", "firstName lastName email avatar") // Adjust user fields as needed
                .skip(skip)
                .limit(limitNum)
                .sort({ createdAt: -1 })
                .lean(),
            Review.countDocuments(query),
        ]);

        return res.status(200).json({
            pagination: {
                page: pageNum,
                limit: limitNum,
                totalDbRecord: total,
                totalPages: Math.ceil(total / limitNum),
            },
            message: "Reviews retrieved successfully",
            reviews,
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Delete a Review
// ----------------------
export const deleteReview: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;
        const userId = (req.user as any)?._id;
        const adminId = (req.admin as any)?._id;

        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid review ID" });
        }

        const review = await Review.findById(id);
        if (!review) {
            return res.status(404).json({ message: "Review not found" });
        }

        // Only the user who made the review OR an admin can delete it
        if (!adminId && review.userId.toString() !== userId.toString()) {
            return res.status(403).json({
                message: "You are not authorized to delete this review.",
            });
        }

        review.isDeleted = true;
        await review.save();

        return res.status(200).json({ message: "Review deleted successfully" });
    } catch (error) {
        next(error);
    }
};
