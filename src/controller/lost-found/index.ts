import { Request, Response } from "express";
import { Types } from "mongoose";
import LostFoundItem from "#src/models/lost-found-items";
import LostFoundClaim from "#src/models/lost-found-claims";
import Upload from "#src/models/upload";
import { LostFoundStatus } from "#src/types/lost-found-items.model";

const ALLOWED_ITEM_STATUSES: LostFoundStatus[] = [
    "lost",
    "found",
    "claimed",
    "approved",
    "closed",
];

function escapeRegex(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function safeImageRef(image: any) {
    if (!image || typeof image !== "object" || !image._id || !image.url) {
        return null;
    }
    return {
        _id: image._id,
        url: image.url,
        publicId: image.publicId,
        resourceType: image.resourceType,
    };
}

function sanitizeItemForGuest(item: any, myClaim?: any) {
    return {
        _id: item._id,
        hotelId: item.hotelId,
        title: item.title,
        description: item.description,
        image: safeImageRef(item.image),
        location: item.location || null,
        dateReported: item.dateReported,
        status: item.status,
        closureReason: item.closureReason || null,
        closedAt: item.closedAt || null,
        isOwnReport: Boolean(item.createdByUser),
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        ...(myClaim ? { myClaim } : {}),
    };
}

async function validateOwnedLostFoundImage(
    imageId: unknown,
    ownerId: string,
    expectedOwnerModel: "User" | "Admin",
): Promise<
    | { uploadId?: Types.ObjectId }
    | { error: { status: number; message: string } }
> {
    if (imageId === undefined || imageId === null || imageId === "") {
        return { uploadId: undefined };
    }

    const idStr = String(imageId);
    if (!Types.ObjectId.isValid(idStr)) {
        return {
            error: { status: 400, message: "Invalid image upload ID" },
        };
    }

    const upload = await Upload.findById(idStr)
        .select("_id type ownerId ownerModel")
        .lean();

    if (!upload) {
        return {
            error: { status: 404, message: "Uploaded image not found" },
        };
    }

    if (upload.type !== "lost-found-image") {
        return {
            error: {
                status: 400,
                message: "Invalid upload type for Lost & Found item",
            },
        };
    }

    if (
        !upload.ownerId ||
        String(upload.ownerId) !== String(ownerId) ||
        upload.ownerModel !== expectedOwnerModel
    ) {
        return {
            error: {
                status: 403,
                message: "You do not have permission to attach this image",
            },
        };
    }

    return { uploadId: new Types.ObjectId(idStr) };
}

function parseOptionalDate(raw: unknown): { date?: Date; invalid?: boolean } {
    if (raw === undefined || raw === null || raw === "") {
        return {};
    }
    const parsed = new Date(String(raw));
    if (Number.isNaN(parsed.getTime())) {
        return { invalid: true };
    }
    // Reject dates more than 1 day in the future to catch bogus inputs
    if (parsed.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
        return { invalid: true };
    }
    return { date: parsed };
}

// ============================================================================
// GUEST CONTROLLERS
// ============================================================================

export async function getGuestLostFoundItems(req: Request, res: Response) {
    try {
        const userId = (req as any).user?._id;
        if (!userId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const [myReportsRaw, foundItemsRaw, myClaimsRaw] = await Promise.all([
            LostFoundItem.find({
                createdByUser: userId,
                isActive: true,
            })
                .select("-internalNotes")
                .populate("image", "url publicId resourceType")
                .populate({
                    path: "approvedClaimId",
                    select: "status decisionNote reviewedAt",
                })
                .sort({ createdAt: -1 })
                .lean(),
            LostFoundItem.find({
                createdByAdmin: { $ne: null },
                status: { $in: ["found", "claimed"] },
                isActive: true,
            })
                .select("-internalNotes")
                .populate("image", "url publicId resourceType")
                .sort({ createdAt: -1 })
                .lean(),
            LostFoundClaim.find({ claimantUserId: userId })
                .select(
                    "itemId status explanation supportingDetails decisionNote reviewedAt createdAt",
                )
                .sort({ createdAt: -1 })
                .lean(),
        ]);

        const claimByItemId = new Map<string, any>();
        for (const claim of myClaimsRaw) {
            const key = String(claim.itemId);
            if (!claimByItemId.has(key)) {
                claimByItemId.set(key, claim);
            }
        }

        const myReports = myReportsRaw.map((item: any) => ({
            ...sanitizeItemForGuest(item),
            approvedClaim:
                item.approvedClaimId && typeof item.approvedClaimId === "object"
                    ? {
                          status: item.approvedClaimId.status,
                          decisionNote: item.approvedClaimId.decisionNote || null,
                          reviewedAt: item.approvedClaimId.reviewedAt || null,
                      }
                    : null,
        }));

        const foundItems = foundItemsRaw.map((item: any) =>
            sanitizeItemForGuest(item, claimByItemId.get(String(item._id)) || null),
        );

        return res.status(200).json({
            message: "Lost & Found items retrieved successfully",
            myReports,
            foundItems,
        });
    } catch (error) {
        console.error("Error fetching guest Lost & Found items:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}

export async function getGuestLostFoundItemById(req: Request, res: Response) {
    try {
        const userId = (req as any).user?._id;
        if (!userId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const { id } = req.params;
        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid item ID" });
        }

        const item = await LostFoundItem.findOne({ _id: id, isActive: true })
            .select("-internalNotes")
            .populate("image", "url publicId resourceType")
            .lean();

        if (!item) {
            return res.status(404).json({ message: "Item not found" });
        }

        const isOwner =
            item.createdByUser &&
            String(item.createdByUser) === String(userId);
        const isGuestVisibleFoundItem =
            Boolean(item.createdByAdmin) &&
            ["found", "claimed", "approved", "closed"].includes(item.status);

        if (!isOwner && !isGuestVisibleFoundItem) {
            return res
                .status(403)
                .json({ message: "You do not have permission to view this item" });
        }

        const myClaim = await LostFoundClaim.findOne({
            itemId: item._id,
            claimantUserId: userId,
        })
            .select(
                "itemId status explanation supportingDetails decisionNote reviewedAt createdAt",
            )
            .sort({ createdAt: -1 })
            .lean();

        return res.status(200).json({
            message: "Item retrieved successfully",
            item: sanitizeItemForGuest(item, myClaim || null),
        });
    } catch (error) {
        console.error("Error fetching guest Lost & Found item:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}

export async function reportLostItem(req: Request, res: Response) {
    try {
        const userId = (req as any).user?._id;
        if (!userId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const { title, description, location, dateReported, imageId, image } =
            req.body || {};

        const cleanTitle = typeof title === "string" ? title.trim() : "";
        const cleanDesc =
            typeof description === "string" ? description.trim() : "";
        const cleanLocation =
            typeof location === "string" ? location.trim() : "";

        if (cleanTitle.length < 2 || cleanTitle.length > 150) {
            return res.status(400).json({
                message: "Item title must be between 2 and 150 characters",
            });
        }

        if (cleanDesc.length < 5 || cleanDesc.length > 2000) {
            return res.status(400).json({
                message: "Description must be between 5 and 2000 characters",
            });
        }

        if (cleanLocation.length < 2 || cleanLocation.length > 200) {
            return res.status(400).json({
                message: "Location must be between 2 and 200 characters",
            });
        }

        const { date, invalid } = parseOptionalDate(dateReported);
        if (invalid) {
            return res.status(400).json({ message: "Invalid dateReported" });
        }

        const imgValidation = await validateOwnedLostFoundImage(
            imageId ?? image,
            String(userId),
            "User",
        );
        if ("error" in imgValidation) {
            return res
                .status(imgValidation.error.status)
                .json({ message: imgValidation.error.message });
        }

        // Guests can only create lost reports; ignore any client-supplied status/admin fields
        const created = await LostFoundItem.create({
            createdByUser: userId,
            title: cleanTitle,
            description: cleanDesc,
            location: cleanLocation,
            dateReported: date || new Date(),
            image: imgValidation.uploadId,
            status: "lost",
        });

        const populated = await LostFoundItem.findById(created._id)
            .select("-internalNotes")
            .populate("image", "url publicId resourceType")
            .lean();

        return res.status(201).json({
            message: "Lost item report submitted successfully",
            item: sanitizeItemForGuest(populated),
        });
    } catch (error) {
        console.error("Error reporting lost item:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}

export async function submitLostFoundClaim(req: Request, res: Response) {
    try {
        const userId = (req as any).user?._id;
        if (!userId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const { id } = req.params;
        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid item ID" });
        }

        const { explanation, supportingDetails, evidenceImageId } =
            req.body || {};

        const cleanExplanation =
            typeof explanation === "string" ? explanation.trim() : "";
        const cleanSupporting =
            typeof supportingDetails === "string"
                ? supportingDetails.trim()
                : "";

        if (cleanExplanation.length < 10 || cleanExplanation.length > 2000) {
            return res.status(400).json({
                message:
                    "Ownership explanation must be between 10 and 2000 characters",
            });
        }

        if (cleanSupporting.length > 1000) {
            return res.status(400).json({
                message: "Supporting details must be 1000 characters or fewer",
            });
        }

        const item = await LostFoundItem.findOne({ _id: id, isActive: true })
            .select("_id status createdByAdmin approvedClaimId")
            .lean();

        if (!item) {
            return res.status(404).json({ message: "Found item not found" });
        }

        if (!item.createdByAdmin) {
            return res.status(403).json({
                message: "Claims can only be submitted for hotel-recorded found items",
            });
        }

        if (!["found", "claimed"].includes(item.status) || item.approvedClaimId) {
            return res.status(400).json({
                message: "This item is no longer accepting ownership claims",
            });
        }

        const existingPending = await LostFoundClaim.findOne({
            itemId: item._id,
            claimantUserId: userId,
            status: "pending",
        })
            .select("_id")
            .lean();

        if (existingPending) {
            return res.status(409).json({
                message: "You already have a pending claim for this item",
            });
        }

        const evidenceValidation = await validateOwnedLostFoundImage(
            evidenceImageId,
            String(userId),
            "User",
        );
        if ("error" in evidenceValidation) {
            return res
                .status(evidenceValidation.error.status)
                .json({ message: evidenceValidation.error.message });
        }

        let claim;
        try {
            claim = await LostFoundClaim.create({
                itemId: item._id,
                claimantUserId: userId,
                explanation: cleanExplanation,
                supportingDetails: cleanSupporting || undefined,
                evidenceImage: evidenceValidation.uploadId,
                status: "pending",
            });
        } catch (err: any) {
            if (err?.code === 11000) {
                return res.status(409).json({
                    message: "You already have a pending claim for this item",
                });
            }
            throw err;
        }

        await LostFoundItem.findOneAndUpdate(
            { _id: item._id, status: "found" },
            { $set: { status: "claimed" } },
        );

        return res.status(201).json({
            message: "Ownership claim submitted for review",
            claim: {
                _id: claim._id,
                itemId: claim.itemId,
                status: claim.status,
                explanation: claim.explanation,
                supportingDetails: claim.supportingDetails || null,
                createdAt: (claim as any).createdAt,
            },
        });
    } catch (error) {
        console.error("Error submitting claim:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}

export async function getMyClaims(req: Request, res: Response) {
    try {
        const userId = (req as any).user?._id;
        if (!userId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const claims = await LostFoundClaim.find({ claimantUserId: userId })
            .populate({
                path: "itemId",
                select: "title description location dateReported status image closureReason closedAt",
                populate: {
                    path: "image",
                    select: "url publicId resourceType",
                },
            })
            .populate("evidenceImage", "url publicId resourceType")
            .sort({ createdAt: -1 })
            .lean();

        const formatted = claims.map((c: any) => ({
            _id: c._id,
            status: c.status,
            explanation: c.explanation,
            supportingDetails: c.supportingDetails || null,
            evidenceImage: safeImageRef(c.evidenceImage),
            decisionNote: c.decisionNote || null,
            reviewedAt: c.reviewedAt || null,
            createdAt: c.createdAt,
            item:
                c.itemId && typeof c.itemId === "object"
                    ? {
                          _id: c.itemId._id,
                          title: c.itemId.title,
                          description: c.itemId.description,
                          location: c.itemId.location || null,
                          dateReported: c.itemId.dateReported,
                          status: c.itemId.status,
                          image: safeImageRef(c.itemId.image),
                          closureReason: c.itemId.closureReason || null,
                          closedAt: c.itemId.closedAt || null,
                      }
                    : null,
        }));

        return res.status(200).json({
            message: "Claims retrieved successfully",
            claims: formatted,
        });
    } catch (error) {
        console.error("Error fetching user claims:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}

// ============================================================================
// ADMIN / STAFF CONTROLLERS
// ============================================================================

export async function getAdminLostFoundItems(req: Request, res: Response) {
    try {
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
        const skip = (page - 1) * limit;

        const { status, type, search } = req.query as {
            status?: string;
            type?: string;
            search?: string;
        };

        const query: Record<string, any> = { isActive: true };

        if (status && ALLOWED_ITEM_STATUSES.includes(status as LostFoundStatus)) {
            query.status = status;
        }

        if (type === "lost") {
            query.createdByUser = { $ne: null };
        } else if (type === "found") {
            query.createdByAdmin = { $ne: null };
        }

        if (search && search.trim()) {
            const regex = new RegExp(escapeRegex(search.trim()), "i");
            query.$or = [
                { title: regex },
                { description: regex },
                { location: regex },
            ];
        }

        const [items, total] = await Promise.all([
            LostFoundItem.find(query)
                .populate("image", "url publicId resourceType")
                .populate("createdByUser", "fullName email phone userId")
                .populate("createdByAdmin", "fullName role email")
                .populate("closedBy", "fullName role")
                .populate({
                    path: "approvedClaimId",
                    select: "claimantUserId explanation status reviewedAt decisionNote",
                    populate: {
                        path: "claimantUserId",
                        select: "fullName email phone userId",
                    },
                })
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            LostFoundItem.countDocuments(query),
        ]);

        const itemIds = items.map((i: any) => i._id);
        const pendingCounts = itemIds.length
            ? await LostFoundClaim.aggregate([
                  {
                      $match: {
                          itemId: { $in: itemIds },
                          status: "pending",
                      },
                  },
                  { $group: { _id: "$itemId", count: { $sum: 1 } } },
              ])
            : [];

        const pendingMap = new Map<string, number>();
        for (const row of pendingCounts) {
            pendingMap.set(String(row._id), row.count);
        }

        const enriched = items.map((item: any) => ({
            ...item,
            image: safeImageRef(item.image),
            pendingClaimsCount: pendingMap.get(String(item._id)) || 0,
        }));

        return res.status(200).json({
            message: "Lost & Found records retrieved successfully",
            items: enriched,
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.max(1, Math.ceil(total / limit)),
            },
        });
    } catch (error) {
        console.error("Error fetching admin Lost & Found items:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}

export async function getAdminLostFoundItemById(req: Request, res: Response) {
    try {
        const { id } = req.params;
        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid item ID" });
        }

        const item = await LostFoundItem.findOne({ _id: id, isActive: true })
            .populate("image", "url publicId resourceType")
            .populate("createdByUser", "fullName email phone userId")
            .populate("createdByAdmin", "fullName role email")
            .populate("closedBy", "fullName role")
            .populate({
                path: "approvedClaimId",
                populate: {
                    path: "claimantUserId",
                    select: "fullName email phone userId",
                },
            })
            .lean();

        if (!item) {
            return res.status(404).json({ message: "Item not found" });
        }

        const claims = await LostFoundClaim.find({ itemId: item._id })
            .populate("claimantUserId", "fullName email phone userId")
            .populate("evidenceImage", "url publicId resourceType")
            .populate("reviewedBy", "fullName role")
            .sort({ createdAt: -1 })
            .lean();

        return res.status(200).json({
            message: "Lost & Found item retrieved successfully",
            item: {
                ...item,
                image: safeImageRef(item.image),
            },
            claims: claims.map((c: any) => ({
                ...c,
                evidenceImage: safeImageRef(c.evidenceImage),
            })),
        });
    } catch (error) {
        console.error("Error fetching admin Lost & Found item:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}

export async function recordFoundItem(req: Request, res: Response) {
    try {
        const adminId = (req as any).admin?._id;
        if (!adminId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const {
            title,
            description,
            location,
            dateReported,
            internalNotes,
            imageId,
            image,
        } = req.body || {};

        const cleanTitle = typeof title === "string" ? title.trim() : "";
        const cleanDesc =
            typeof description === "string" ? description.trim() : "";
        const cleanLocation =
            typeof location === "string" ? location.trim() : "";
        const cleanNotes =
            typeof internalNotes === "string" ? internalNotes.trim() : "";

        if (cleanTitle.length < 2 || cleanTitle.length > 150) {
            return res.status(400).json({
                message: "Item title must be between 2 and 150 characters",
            });
        }

        if (cleanDesc.length < 5 || cleanDesc.length > 2000) {
            return res.status(400).json({
                message: "Description must be between 5 and 2000 characters",
            });
        }

        if (cleanLocation.length < 2 || cleanLocation.length > 200) {
            return res.status(400).json({
                message: "Location must be between 2 and 200 characters",
            });
        }

        if (cleanNotes.length > 2000) {
            return res.status(400).json({
                message: "Internal notes must be 2000 characters or fewer",
            });
        }

        const { date, invalid } = parseOptionalDate(dateReported);
        if (invalid) {
            return res.status(400).json({ message: "Invalid dateReported" });
        }

        const imgValidation = await validateOwnedLostFoundImage(
            imageId ?? image,
            String(adminId),
            "Admin",
        );
        if ("error" in imgValidation) {
            return res
                .status(imgValidation.error.status)
                .json({ message: imgValidation.error.message });
        }

        const created = await LostFoundItem.create({
            createdByAdmin: adminId,
            title: cleanTitle,
            description: cleanDesc,
            location: cleanLocation,
            dateReported: date || new Date(),
            internalNotes: cleanNotes || undefined,
            image: imgValidation.uploadId,
            status: "found",
        });

        const populated = await LostFoundItem.findById(created._id)
            .populate("image", "url publicId resourceType")
            .populate("createdByAdmin", "fullName role email")
            .lean();

        return res.status(201).json({
            message: "Found item recorded successfully",
            item: {
                ...populated,
                image: safeImageRef(populated?.image),
            },
        });
    } catch (error) {
        console.error("Error recording found item:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}

export async function updateAdminLostFoundItem(req: Request, res: Response) {
    try {
        const admin = (req as any).admin;
        if (!admin?._id) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const { id } = req.params;
        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid item ID" });
        }

        const item = await LostFoundItem.findOne({ _id: id, isActive: true });
        if (!item) {
            return res.status(404).json({ message: "Item not found" });
        }

        if (item.status === "closed") {
            return res.status(400).json({
                message: "Closed cases cannot be modified",
            });
        }

        const {
            title,
            description,
            location,
            internalNotes,
            status,
            closureReason,
        } = req.body || {};

        if (title !== undefined) {
            const cleanTitle = typeof title === "string" ? title.trim() : "";
            if (cleanTitle.length < 2 || cleanTitle.length > 150) {
                return res.status(400).json({
                    message: "Item title must be between 2 and 150 characters",
                });
            }
            item.title = cleanTitle;
        }

        if (description !== undefined) {
            const cleanDesc =
                typeof description === "string" ? description.trim() : "";
            if (cleanDesc.length < 5 || cleanDesc.length > 2000) {
                return res.status(400).json({
                    message:
                        "Description must be between 5 and 2000 characters",
                });
            }
            item.description = cleanDesc;
        }

        if (location !== undefined) {
            const cleanLocation =
                typeof location === "string" ? location.trim() : "";
            if (cleanLocation.length < 2 || cleanLocation.length > 200) {
                return res.status(400).json({
                    message: "Location must be between 2 and 200 characters",
                });
            }
            item.location = cleanLocation;
        }

        if (internalNotes !== undefined) {
            const cleanNotes =
                typeof internalNotes === "string" ? internalNotes.trim() : "";
            if (cleanNotes.length > 2000) {
                return res.status(400).json({
                    message: "Internal notes must be 2000 characters or fewer",
                });
            }
            item.internalNotes = cleanNotes;
        }

        if (status !== undefined && status !== item.status) {
            if (!ALLOWED_ITEM_STATUSES.includes(status)) {
                return res.status(400).json({ message: "Invalid item status" });
            }

            if (status === "approved") {
                return res.status(400).json({
                    message:
                        "Items can only transition to approved by approving a claim",
                });
            }

            if (status === "closed") {
                const normalizedRole =
                    admin.role === "super admin" ? "super-admin" : admin.role;
                if (!["admin", "super-admin"].includes(normalizedRole)) {
                    return res.status(403).json({
                        message:
                            "Only Admin or Super Admin can close Lost & Found cases",
                    });
                }

                const cleanReason =
                    typeof closureReason === "string"
                        ? closureReason.trim()
                        : "";
                if (cleanReason.length > 500) {
                    return res.status(400).json({
                        message:
                            "Closure reason must be 500 characters or fewer",
                    });
                }

                item.status = "closed";
                item.closureReason =
                    cleanReason ||
                    (item.approvedClaimId
                        ? "Item returned to approved owner"
                        : "Case closed by administrator");
                item.closedBy = admin._id;
                item.closedAt = new Date();
            } else if (item.status === "lost" && status === "found") {
                item.status = "found";
            } else {
                return res.status(400).json({
                    message: `Invalid status transition from '${item.status}' to '${status}'`,
                });
            }
        }

        await item.save();

        const updated = await LostFoundItem.findById(item._id)
            .populate("image", "url publicId resourceType")
            .populate("createdByUser", "fullName email phone userId")
            .populate("createdByAdmin", "fullName role email")
            .populate("closedBy", "fullName role")
            .lean();

        return res.status(200).json({
            message: "Lost & Found item updated successfully",
            item: {
                ...updated,
                image: safeImageRef(updated?.image),
            },
        });
    } catch (error) {
        console.error("Error updating admin Lost & Found item:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}

export async function getAdminClaims(req: Request, res: Response) {
    try {
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
        const skip = (page - 1) * limit;

        const { status, itemId } = req.query as {
            status?: string;
            itemId?: string;
        };

        const query: Record<string, any> = {};
        if (status && ["pending", "approved", "rejected"].includes(status)) {
            query.status = status;
        }
        if (itemId) {
            if (!Types.ObjectId.isValid(itemId)) {
                return res.status(400).json({ message: "Invalid item ID" });
            }
            query.itemId = itemId;
        }

        const [claims, total] = await Promise.all([
            LostFoundClaim.find(query)
                .populate({
                    path: "itemId",
                    select: "title description location dateReported status internalNotes image approvedClaimId",
                    populate: {
                        path: "image",
                        select: "url publicId resourceType",
                    },
                })
                .populate("claimantUserId", "fullName email phone userId")
                .populate("evidenceImage", "url publicId resourceType")
                .populate("reviewedBy", "fullName role")
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            LostFoundClaim.countDocuments(query),
        ]);

        const formatted = claims.map((c: any) => ({
            ...c,
            evidenceImage: safeImageRef(c.evidenceImage),
            itemId:
                c.itemId && typeof c.itemId === "object"
                    ? {
                          ...c.itemId,
                          image: safeImageRef(c.itemId.image),
                      }
                    : c.itemId,
        }));

        return res.status(200).json({
            message: "Claims retrieved successfully",
            claims: formatted,
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.max(1, Math.ceil(total / limit)),
            },
        });
    } catch (error) {
        console.error("Error fetching admin claims:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}

export async function reviewLostFoundClaim(req: Request, res: Response) {
    try {
        const adminId = (req as any).admin?._id;
        if (!adminId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const { claimId } = req.params;
        if (!Types.ObjectId.isValid(claimId)) {
            return res.status(400).json({ message: "Invalid claim ID" });
        }

        const { decision, decisionNote } = req.body || {};
        if (!["approved", "rejected"].includes(decision)) {
            return res.status(400).json({
                message: "Decision must be either 'approved' or 'rejected'",
            });
        }

        const cleanNote =
            typeof decisionNote === "string" ? decisionNote.trim() : "";
        if (cleanNote.length > 1000) {
            return res.status(400).json({
                message: "Decision note must be 1000 characters or fewer",
            });
        }

        const existingClaim = await LostFoundClaim.findById(claimId).lean();
        if (!existingClaim) {
            return res.status(404).json({ message: "Claim not found" });
        }

        if (existingClaim.status !== "pending") {
            return res.status(409).json({
                message: `Claim has already been ${existingClaim.status}`,
            });
        }

        const now = new Date();

        if (decision === "approved") {
            // Atomically lock the item so concurrent approval requests cannot both succeed
            const updatedItem = await LostFoundItem.findOneAndUpdate(
                {
                    _id: existingClaim.itemId,
                    status: { $in: ["found", "claimed"] },
                    approvedClaimId: null,
                    isActive: true,
                },
                {
                    $set: {
                        status: "approved",
                        approvedClaimId: existingClaim._id,
                    },
                },
                { new: true },
            ).lean();

            if (!updatedItem) {
                return res.status(409).json({
                    message:
                        "Item is no longer eligible for claim approval (already approved or closed)",
                });
            }

            const approvedClaim = await LostFoundClaim.findOneAndUpdate(
                { _id: existingClaim._id, status: "pending" },
                {
                    $set: {
                        status: "approved",
                        decisionNote:
                            cleanNote ||
                            "Ownership verified and claim approved.",
                        reviewedBy: adminId,
                        reviewedAt: now,
                    },
                },
                { new: true },
            )
                .populate("claimantUserId", "fullName email phone userId")
                .populate("reviewedBy", "fullName role")
                .lean();

            // Automatically reject all competing pending claims on the same item
            await LostFoundClaim.updateMany(
                {
                    itemId: existingClaim.itemId,
                    _id: { $ne: existingClaim._id },
                    status: "pending",
                },
                {
                    $set: {
                        status: "rejected",
                        decisionNote:
                            "Another ownership claim was approved for this item.",
                        reviewedBy: adminId,
                        reviewedAt: now,
                    },
                },
            );

            return res.status(200).json({
                message: "Claim approved successfully",
                claim: approvedClaim,
                item: updatedItem,
            });
        }

        // Decision === "rejected"
        const rejectedClaim = await LostFoundClaim.findOneAndUpdate(
            { _id: existingClaim._id, status: "pending" },
            {
                $set: {
                    status: "rejected",
                    decisionNote:
                        cleanNote ||
                        "Ownership could not be verified from the details provided.",
                    reviewedBy: adminId,
                    reviewedAt: now,
                },
            },
            { new: true },
        )
            .populate("claimantUserId", "fullName email phone userId")
            .populate("reviewedBy", "fullName role")
            .lean();

        if (!rejectedClaim) {
            return res.status(409).json({
                message: "Claim has already been reviewed",
            });
        }

        const remainingPending = await LostFoundClaim.countDocuments({
            itemId: existingClaim.itemId,
            status: "pending",
        });

        if (remainingPending === 0) {
            await LostFoundItem.findOneAndUpdate(
                { _id: existingClaim.itemId, status: "claimed" },
                { $set: { status: "found" } },
            );
        }

        return res.status(200).json({
            message: "Claim rejected successfully",
            claim: rejectedClaim,
        });
    } catch (error) {
        console.error("Error reviewing claim:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}
