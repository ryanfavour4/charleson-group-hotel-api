import { Request, Response } from "express";
import { Types } from "mongoose";
import User from "#src/models/user";
import RoomTypes from "#src/models/room-type";

async function fetchPopulatedWishlist(userId: string) {
    const user = await User.findById(userId)
        .select("wishlist")
        .populate({
            path: "wishlist",
            populate: [
                { path: "images" },
                { path: "hotelId", select: "name city country" },
            ],
        })
        .lean();

    if (!user) return null;

    const rawWishlist = Array.isArray(user.wishlist) ? user.wishlist : [];
    return rawWishlist.filter((item: any) => Boolean(item && item._id));
}

export async function getMyWishlist(req: Request, res: Response) {
    try {
        const userId = (req as any).user?._id;
        if (!userId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const wishlist = await fetchPopulatedWishlist(String(userId));
        if (wishlist === null) {
            return res.status(404).json({ message: "User not found" });
        }

        return res.status(200).json({
            message: "Wishlist retrieved successfully",
            wishlist,
            count: wishlist.length,
        });
    } catch (error) {
        console.error("Error fetching wishlist:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}

export async function addToWishlist(req: Request, res: Response) {
    try {
        const userId = (req as any).user?._id;
        if (!userId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const roomTypeId = req.params.roomTypeId || req.body?.roomTypeId;
        if (!roomTypeId || !Types.ObjectId.isValid(String(roomTypeId))) {
            return res.status(400).json({ message: "Invalid room type ID" });
        }

        const roomType = await RoomTypes.findById(roomTypeId)
            .select("_id status")
            .lean();

        if (!roomType) {
            return res.status(404).json({ message: "Room type not found" });
        }

        if (roomType.status === "inactive") {
            return res
                .status(400)
                .json({ message: "This room type is currently unavailable" });
        }

        const updatedUser = await User.findByIdAndUpdate(
            userId,
            { $addToSet: { wishlist: roomType._id } },
            { new: true },
        ).select("_id");

        if (!updatedUser) {
            return res.status(404).json({ message: "User not found" });
        }

        const wishlist = (await fetchPopulatedWishlist(String(userId))) || [];

        return res.status(200).json({
            message: "Room added to wishlist",
            wishlist,
            count: wishlist.length,
        });
    } catch (error) {
        console.error("Error adding to wishlist:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}

export async function removeFromWishlist(req: Request, res: Response) {
    try {
        const userId = (req as any).user?._id;
        if (!userId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const roomTypeId = req.params.roomTypeId || req.body?.roomTypeId;
        if (!roomTypeId || !Types.ObjectId.isValid(String(roomTypeId))) {
            return res.status(400).json({ message: "Invalid room type ID" });
        }

        const updatedUser = await User.findByIdAndUpdate(
            userId,
            { $pull: { wishlist: new Types.ObjectId(String(roomTypeId)) } },
            { new: true },
        ).select("_id");

        if (!updatedUser) {
            return res.status(404).json({ message: "User not found" });
        }

        const wishlist = (await fetchPopulatedWishlist(String(userId))) || [];

        return res.status(200).json({
            message: "Room removed from wishlist",
            wishlist,
            count: wishlist.length,
        });
    } catch (error) {
        console.error("Error removing from wishlist:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}
