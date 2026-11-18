import { RequestHandler } from "express";
import { Types } from "mongoose";
import Review from "#src/models/review";
import RoomType from "#src/models/room-type";
import Service from "#src/models/service";

// ----------------------
// Calculate a Review
// ----------------------
async function recalculateRoomTypeRating(roomTypeId: string) {
    try {
        // ✅ 1. Validate ID early (prevents crashes)
        if (!Types.ObjectId.isValid(roomTypeId)) {
            console.warn(
                "Invalid roomTypeId passed to rating calc:",
                roomTypeId,
            );
            return;
        }

        const objectId = new Types.ObjectId(roomTypeId);

        // ✅ 2. Aggregate ratings from non-deleted reviews only
        const stats = await Review.aggregate([
            {
                $match: {
                    roomTypeId: objectId,
                    isDeleted: { $ne: true },
                },
            },
            {
                $group: {
                    _id: "$roomTypeId",
                    avgRating: { $avg: "$rating" },
                    totalReviews: { $sum: 1 },
                },
            },
        ]);

        const result = stats?.[0];

        // ✅ 3. Prepare safe values
        const average = result?.avgRating
            ? Number(result.avgRating.toFixed(1))
            : 0;

        const totalReviews = result?.totalReviews || 0;

        // ✅ 4. Update with validation + existence check
        const updated = await RoomType.findByIdAndUpdate(
            objectId,
            {
                $set: {
                    rating: {
                        average,
                        totalReviews,
                    },
                },
            },
            {
                new: true, // return updated doc
                runValidators: true, // respect schema rules
            },
        );

        // ✅ 5. Handle missing roomType
        if (!updated) {
            console.warn(
                "RoomType not found during rating recalculation:",
                roomTypeId,
            );
        }

        // (Optional debug)
        // console.log("Updated rating:", updated?.rating);
    } catch (error) {
        console.error("Error recalculating room type rating:", error);
    }
}

async function recalculateServiceRating(serviceId: string) {
    try {
        if (!Types.ObjectId.isValid(serviceId)) {
            console.warn(
                "Invalid serviceId passed to rating calc:",
                serviceId,
            );
            return;
        }

        const objectId = new Types.ObjectId(serviceId);

        const stats = await Review.aggregate([
            {
                $match: {
                    serviceId: objectId,
                    isDeleted: { $ne: true },
                },
            },
            {
                $group: {
                    _id: "$serviceId",
                    avgRating: { $avg: "$rating" },
                    totalReviews: { $sum: 1 },
                },
            },
        ]);

        const result = stats?.[0];
        const average = result?.avgRating
            ? Number(result.avgRating.toFixed(1))
            : 0;
        const totalReviews = result?.totalReviews || 0;

        await Service.findByIdAndUpdate(
            objectId,
            {
                $set: {
                    rating: {
                        average,
                        totalReviews,
                    },
                },
            },
            {
                new: true,
                runValidators: true,
            },
        );
    } catch (error) {
        console.error("Error recalculating service rating:", error);
    }
}

// ----------------------
// Create a Review
// ----------------------
export const createReview: RequestHandler = async (req, res, next) => {
    try {
        const userId = (req.user as any)?._id;
        const { roomTypeId, serviceId, rating, comment } = req.body;

        if (!userId) {
            return res.status(401).json({
                message: "Unauthorized. User must be logged in.",
            });
        }

        if (rating < 1 || rating > 5) {
            return res.status(400).json({
                message: "Rating must be between 1 and 5.",
            });
        }

        const review = await Review.create({
            userId,
            roomTypeId: roomTypeId || undefined,
            serviceId: serviceId || undefined,
            rating,
            comment,
        });

        // 🔥 UPDATE RATINGS
        if (roomTypeId) {
            await recalculateRoomTypeRating(roomTypeId);
        }
        if (serviceId) {
            await recalculateServiceRating(serviceId);
        }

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
                // Adjust user fields as needed
                .populate("userId", "fullName email avatar")
                // Add populate for roomTypeId (selecting only necessary fields to keep payload light)
                .populate("roomTypeId", "name slug images basePrice bedType")
                // Add populate for serviceId in case it's a service review
                .populate("serviceId", "name slug coverImage images price rating")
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

        if (review.roomTypeId) {
            await recalculateRoomTypeRating(review.roomTypeId.toString());
        }
        if (review.serviceId) {
            await recalculateServiceRating(review.serviceId.toString());
        }

        return res.status(200).json({ message: "Review deleted successfully" });
    } catch (error) {
        next(error);
    }
};
