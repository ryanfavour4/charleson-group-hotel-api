import { RequestHandler } from "express";
import mongoose, { Types } from "mongoose";
import Service from "#src/models/service";
import ServiceBooking from "#src/models/service-booking";
import Upload from "#src/models/upload";
import { getOrCreateDefaultHotel } from "../hotel";
import {
    SERVICE_BOOKING_MODES,
    SERVICE_PRICE_UNITS,
    SERVICE_PRICING_MODES,
    SERVICE_STATUSES,
    ServiceBookingMode,
    ServicePricingMode,
    isValidBookingPricingCombination,
} from "#src/types/service.model";

// Helper to generate slug
export function slugify(text: string): string {
    return text
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

// Helper to extract ObjectId string from an ID or an object containing _id / id
export function extractUploadId(val: any): string | null {
    if (!val) return null;
    if (typeof val === "string") return val.trim();
    if (typeof val === "object") {
        if (val._id) return String(val._id).trim();
        if (val.id) return String(val.id).trim();
    }
    return null;
}

// ----------------------
// Create Service (Admin)
// ----------------------
export const createService: RequestHandler = async (req, res, next) => {
    try {
        const {
            name,
            slug: userSlug,
            description,
            category,
            coverImage,
            images = [],
            items = [],
            status = "draft",
            sortOrder = 0,
            bookingMode,
            pricingMode,
            price,
            priceUnit,
            amenities = [],
        } = req.body;

        // 1. Basic required fields validation
        if (!name || !description || !coverImage || !bookingMode || !pricingMode) {
            return res.status(400).json({
                message: "Missing required fields: name, description, coverImage, bookingMode, and pricingMode are required.",
            });
        }

        // 2. Validate Enums
        if (!SERVICE_BOOKING_MODES.includes(bookingMode)) {
            return res.status(400).json({
                message: `Invalid bookingMode. Allowed: ${SERVICE_BOOKING_MODES.join(", ")}`,
            });
        }

        if (!SERVICE_PRICING_MODES.includes(pricingMode)) {
            return res.status(400).json({
                message: `Invalid pricingMode. Allowed: ${SERVICE_PRICING_MODES.join(", ")}`,
            });
        }

        if (status && !SERVICE_STATUSES.includes(status)) {
            return res.status(400).json({
                message: `Invalid status. Allowed: ${SERVICE_STATUSES.join(", ")}`,
            });
        }

        // 3. Compatibility check
        if (!isValidBookingPricingCombination(bookingMode as ServiceBookingMode, pricingMode as ServicePricingMode)) {
            return res.status(400).json({
                message: `Incompatible bookingMode "${bookingMode}" and pricingMode "${pricingMode}".`,
            });
        }

        // 4. Validate fixed price rules
        if (pricingMode === "fixed") {
            if (typeof price !== "number" || price < 0) {
                return res.status(400).json({
                    message: "Price is required and must be >= 0 when pricingMode is 'fixed'.",
                });
            }
            if (!priceUnit || !SERVICE_PRICE_UNITS.includes(priceUnit)) {
                return res.status(400).json({
                    message: `priceUnit is required and must be one of: ${SERVICE_PRICE_UNITS.join(", ")} when pricingMode is 'fixed'.`,
                });
            }
        }

        // 5. Slug validation & uniqueness
        const finalSlug = slugify(userSlug || name);
        if (!finalSlug) {
            return res.status(400).json({ message: "Unable to generate a valid slug from service name." });
        }

        const existingService = await Service.findOne({ slug: finalSlug });
        if (existingService) {
            return res.status(400).json({
                message: `Service with slug "${finalSlug}" already exists.`,
            });
        }

        // 6. Validate items if provided
        if (Array.isArray(items)) {
            for (const item of items) {
                if (!item.name || typeof item.name !== "string" || !item.name.trim()) {
                    return res.status(400).json({ message: "Every service item must have a valid name." });
                }
                if (pricingMode === "per_item" && (typeof item.price !== "number" || item.price < 0)) {
                    return res.status(400).json({
                        message: `Item "${item.name}" must have a valid price >= 0 for per_item pricing mode.`,
                    });
                }
            }
        }

        // 7. Validate Upload references (coverImage, images, items[].image)
        const coverId = extractUploadId(coverImage);
        if (!coverId || !mongoose.isValidObjectId(coverId)) {
            return res.status(400).json({
                message: "Invalid or missing coverImage Upload ID. A valid Upload reference ObjectId is required.",
            });
        }

        const galleryIds: string[] = (Array.isArray(images) ? images : [])
            .map(extractUploadId)
            .filter(Boolean) as string[];

        const invalidGalleryIds = galleryIds.filter((id) => !mongoose.isValidObjectId(id));
        if (invalidGalleryIds.length > 0) {
            return res.status(400).json({
                message: "Invalid gallery upload IDs",
                invalidIds: invalidGalleryIds,
            });
        }

        const itemImageIds: string[] = (Array.isArray(items) ? items : [])
            .map((it: any) => extractUploadId(it.image))
            .filter(Boolean) as string[];

        const invalidItemImageIds = itemImageIds.filter((id) => !mongoose.isValidObjectId(id));
        if (invalidItemImageIds.length > 0) {
            return res.status(400).json({
                message: "Invalid item image upload IDs",
                invalidIds: invalidItemImageIds,
            });
        }

        // Verify existence of all upload IDs in Upload collection
        const allUploadIds = Array.from(new Set([coverId, ...galleryIds, ...itemImageIds]));
        const existingUploads = await Upload.find({ _id: { $in: allUploadIds } });
        const existingIds = new Set(existingUploads.map((u) => (u as any)._id.toString()));

        const missingIds = allUploadIds.filter((id) => !existingIds.has(id));
        if (missingIds.length > 0) {
            return res.status(400).json({
                message: "One or more upload IDs do not exist in the Upload collection",
                invalidUploads: missingIds,
            });
        }

        // 8. Process amenities
        let processedAmenities: string[] = [];
        if (amenities !== undefined) {
            if (!Array.isArray(amenities)) {
                return res.status(400).json({ message: "Amenities must be an array of strings." });
            }
            processedAmenities = amenities
                .filter((a: any) => typeof a === "string" && a.trim().length > 0)
                .map((a: string) => a.trim());
        }

        // 9. Resolve hotel
        const hotel = await getOrCreateDefaultHotel();

        // 10. Create Service with Upload references
        const service = await Service.create({
            name: name.trim(),
            slug: finalSlug,
            description,
            category: category ? category.trim() : undefined,
            coverImage: new Types.ObjectId(coverId),
            images: galleryIds.map((id) => new Types.ObjectId(id)),
            amenities: processedAmenities,
            items: items.map((item: any) => {
                const itImgId = extractUploadId(item.image);
                return {
                    _id: item._id && Types.ObjectId.isValid(item._id) ? new Types.ObjectId(item._id) : new Types.ObjectId(),
                    name: item.name.trim(),
                    description: item.description?.trim(),
                    image: itImgId ? new Types.ObjectId(itImgId) : undefined,
                    price: typeof item.price === "number" ? item.price : 0,
                    isActive: item.isActive !== undefined ? Boolean(item.isActive) : (item.isAvailable !== undefined ? Boolean(item.isAvailable) : true),
                };
            }),
            status,
            sortOrder: Number(sortOrder) || 0,
            bookingMode,
            pricingMode,
            price: pricingMode === "fixed" ? price : undefined,
            priceUnit: pricingMode === "fixed" ? priceUnit : undefined,
            hotelId: hotel?._id,
        });

        const populated = await service.populate([
            { path: "coverImage" },
            { path: "images" },
            { path: "items.image" },
            { path: "hotelId" },
        ]);

        return res.status(201).json({
            message: "Service created successfully",
            service: populated,
            data: populated,
        });
    } catch (error) {
        console.error("CREATE SERVICE ERROR:", error);
        next(error);
    }
};

// ----------------------
// Get All Active Services (Public)
// ----------------------
export const getActiveServices: RequestHandler = async (req, res, next) => {
    try {
        const { category, search, page = 1, limit = 50 } = req.query;

        // Public only sees active services
        const query: any = { status: "active" };

        if (category) {
            query.category = { $regex: new RegExp(category as string, "i") };
        }

        if (search) {
            query.$or = [
                { name: { $regex: new RegExp(search as string, "i") } },
                { description: { $regex: new RegExp(search as string, "i") } },
                { category: { $regex: new RegExp(search as string, "i") } },
            ];
        }

        const pageNum = Math.max(parseInt(page as string, 10), 1);
        const limitNum = Math.max(parseInt(limit as string, 10), 1);
        const skip = (pageNum - 1) * limitNum;

        const [services, total] = await Promise.all([
            Service.find(query)
                .populate("coverImage")
                .populate("images")
                .populate("items.image")
                .populate("hotelId")
                .sort({ sortOrder: 1, createdAt: -1 })
                .skip(skip)
                .limit(limitNum)
                .lean(),
            Service.countDocuments(query),
        ]);

        const sanitizedServices = services.map((s: any) => {
            if (Array.isArray(s.items)) {
                return {
                    ...s,
                    items: s.items.filter((item: any) => item.isActive),
                };
            }
            return s;
        });

        return res.status(200).json({
            message: "Active services fetched successfully",
            services: sanitizedServices,
            data: sanitizedServices,
            pagination: {
                page: pageNum,
                limit: limitNum,
                totalDbRecord: total,
                totalPages: Math.ceil(total / limitNum),
            },
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Get Active Service by Slug (Public)
// ----------------------
export const getActiveServiceBySlug: RequestHandler = async (req, res, next) => {
    try {
        const { slug } = req.params;

        if (!slug) {
            return res.status(400).json({ message: "Slug is required" });
        }

        // Only active services are accessible publicly
        const normalizedSlug = slug.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-");
        let service = await Service.findOne({ slug: slug.toLowerCase(), status: "active" })
            .populate("coverImage")
            .populate("images")
            .populate("items.image")
            .populate("hotelId")
            .lean();

        if (!service && normalizedSlug !== slug.toLowerCase()) {
            service = await Service.findOne({ slug: normalizedSlug, status: "active" })
                .populate("coverImage")
                .populate("images")
                .populate("items.image")
                .populate("hotelId")
                .lean();
        }

        if (!service) {
            return res.status(404).json({
                message: "Service not found or not currently active",
            });
        }

        // Filter out inactive items for public view
        if (Array.isArray(service.items)) {
            service.items = service.items.filter((item: any) => item.isActive);
        }

        return res.status(200).json({
            message: "Service fetched successfully",
            service,
            data: service,
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Get Service by ID
// ----------------------
export const getServiceById: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid service ID" });
        }

        const service = await Service.findById(id)
            .populate("coverImage")
            .populate("images")
            .populate("items.image")
            .populate("hotelId")
            .lean();

        if (!service) {
            return res.status(404).json({ message: "Service not found" });
        }

        // If not admin, hide if not active
        if (!(req as any).admin && service.status !== "active") {
            return res.status(404).json({ message: "Service not found or inactive" });
        }

        return res.status(200).json({
            message: "Service fetched successfully",
            service,
            data: service,
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Get All Services (Admin - includes draft, active, inactive)
// ----------------------
export const getAllServicesAdmin: RequestHandler = async (req, res, next) => {
    try {
        const { status, category, search, page = 1, limit = 50 } = req.query;

        const query: any = {};
        if (status) query.status = status;
        if (category) query.category = { $regex: new RegExp(category as string, "i") };
        if (search) {
            query.$or = [
                { name: { $regex: new RegExp(search as string, "i") } },
                { description: { $regex: new RegExp(search as string, "i") } },
            ];
        }

        const pageNum = Math.max(parseInt(page as string, 10), 1);
        const limitNum = Math.max(parseInt(limit as string, 10), 1);
        const skip = (pageNum - 1) * limitNum;

        const [services, total] = await Promise.all([
            Service.find(query)
                .populate("coverImage")
                .populate("images")
                .populate("items.image")
                .populate("hotelId")
                .sort({ sortOrder: 1, createdAt: -1 })
                .skip(skip)
                .limit(limitNum)
                .lean(),
            Service.countDocuments(query),
        ]);

        return res.status(200).json({
            message: "All services fetched successfully",
            services,
            pagination: {
                page: pageNum,
                limit: limitNum,
                totalDbRecord: total,
                totalPages: Math.ceil(total / limitNum),
            },
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Update Service (Admin)
// ----------------------
export const updateService: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid service ID" });
        }

        const service = await Service.findById(id);
        if (!service) {
            return res.status(404).json({ message: "Service not found" });
        }

        const {
            name,
            slug: userSlug,
            description,
            category,
            coverImage,
            images,
            items,
            status,
            sortOrder,
            bookingMode,
            pricingMode,
            price,
            priceUnit,
            amenities,
        } = req.body;

        const newBookingMode = bookingMode || service.bookingMode;
        const newPricingMode = pricingMode || service.pricingMode;

        // Compatibility check
        if (!isValidBookingPricingCombination(newBookingMode, newPricingMode)) {
            return res.status(400).json({
                message: `Incompatible bookingMode "${newBookingMode}" and pricingMode "${newPricingMode}".`,
            });
        }

        if (newPricingMode === "fixed") {
            const finalPrice = price !== undefined ? price : service.price;
            const finalUnit = priceUnit || service.priceUnit;

            if (typeof finalPrice !== "number" || finalPrice < 0) {
                return res.status(400).json({
                    message: "Price is required and must be >= 0 when pricingMode is 'fixed'.",
                });
            }
            if (!finalUnit || !SERVICE_PRICE_UNITS.includes(finalUnit)) {
                return res.status(400).json({
                    message: `Valid priceUnit is required for fixed pricing mode (${SERVICE_PRICE_UNITS.join(", ")}).`,
                });
            }

            service.price = finalPrice;
            service.priceUnit = finalUnit;
        } else {
            service.price = undefined;
            service.priceUnit = undefined;
        }

        // Slug change validation
        if (userSlug || (name && name !== service.name)) {
            const candidateSlug = slugify(userSlug || name);
            if (candidateSlug !== service.slug) {
                const conflict = await Service.findOne({ slug: candidateSlug, _id: { $ne: id } });
                if (conflict) {
                    return res.status(400).json({
                        message: `Service with slug "${candidateSlug}" already exists.`,
                    });
                }
                service.slug = candidateSlug;
            }
        }

        // Validate coverImage if provided
        let newCoverId: Types.ObjectId | undefined = undefined;
        if (coverImage !== undefined) {
            const extractedCoverId = extractUploadId(coverImage);
            if (!extractedCoverId || !mongoose.isValidObjectId(extractedCoverId)) {
                return res.status(400).json({
                    message: "Invalid coverImage Upload ID. A valid Upload reference ObjectId is required.",
                });
            }
            const exists = await Upload.findById(extractedCoverId);
            if (!exists) {
                return res.status(400).json({
                    message: `Cover image upload with ID "${extractedCoverId}" does not exist.`,
                });
            }
            newCoverId = new Types.ObjectId(extractedCoverId);
        }

        // Validate images (gallery) if provided
        let newGalleryIds: Types.ObjectId[] | undefined = undefined;
        if (images !== undefined) {
            const gIds = (Array.isArray(images) ? images : [])
                .map(extractUploadId)
                .filter(Boolean) as string[];

            const invalidGIds = gIds.filter((id) => !mongoose.isValidObjectId(id));
            if (invalidGIds.length > 0) {
                return res.status(400).json({
                    message: "Invalid gallery upload IDs",
                    invalidIds: invalidGIds,
                });
            }

            if (gIds.length > 0) {
                const existingUploads = await Upload.find({ _id: { $in: gIds } });
                const existingIds = new Set(existingUploads.map((u) => (u as any)._id.toString()));
                const missingIds = gIds.filter((id) => !existingIds.has(id));
                if (missingIds.length > 0) {
                    return res.status(400).json({
                        message: "One or more gallery upload IDs do not exist",
                        invalidUploads: missingIds,
                    });
                }
            }
            newGalleryIds = gIds.map((id) => new Types.ObjectId(id));
        }

        // Validate items image if provided
        let newItems: any[] | undefined = undefined;
        if (items !== undefined && Array.isArray(items)) {
            const itImgIds = items.map((it: any) => extractUploadId(it.image)).filter(Boolean) as string[];
            const invalidItIds = itImgIds.filter((id) => !mongoose.isValidObjectId(id));
            if (invalidItIds.length > 0) {
                return res.status(400).json({
                    message: "Invalid item image upload IDs",
                    invalidIds: invalidItIds,
                });
            }
            if (itImgIds.length > 0) {
                const existingUploads = await Upload.find({ _id: { $in: itImgIds } });
                const existingIds = new Set(existingUploads.map((u) => (u as any)._id.toString()));
                const missingIds = itImgIds.filter((id) => !existingIds.has(id));
                if (missingIds.length > 0) {
                    return res.status(400).json({
                        message: "One or more item upload IDs do not exist",
                        invalidUploads: missingIds,
                    });
                }
            }
            newItems = items.map((item: any) => {
                const itImgId = extractUploadId(item.image);
                return {
                    _id: item._id && Types.ObjectId.isValid(item._id) ? new Types.ObjectId(item._id) : new Types.ObjectId(),
                    name: item.name ? item.name.trim() : "Untitled Item",
                    description: item.description?.trim(),
                    image: itImgId ? new Types.ObjectId(itImgId) : undefined,
                    price: typeof item.price === "number" ? item.price : 0,
                    isActive: item.isActive !== undefined ? Boolean(item.isActive) : (item.isAvailable !== undefined ? Boolean(item.isAvailable) : true),
                };
            });
        }

        if (name) service.name = name.trim();
        if (description) service.description = description;
        if (category !== undefined) service.category = category ? category.trim() : undefined;
        if (newCoverId) service.coverImage = newCoverId as any;
        if (newGalleryIds !== undefined) service.images = newGalleryIds as any;
        if (newItems !== undefined) service.items = newItems as any;
        if (amenities !== undefined) {
            if (!Array.isArray(amenities)) {
                return res.status(400).json({ message: "Amenities must be an array of strings." });
            }
            service.amenities = amenities
                .filter((a: any) => typeof a === "string" && a.trim().length > 0)
                .map((a: string) => a.trim());
        }
        if (status) {
            if (!SERVICE_STATUSES.includes(status)) {
                return res.status(400).json({
                    message: `Invalid status. Allowed: ${SERVICE_STATUSES.join(", ")}`,
                });
            }
            service.status = status;
        }
        if (sortOrder !== undefined) service.sortOrder = Number(sortOrder) || 0;
        service.bookingMode = newBookingMode;
        service.pricingMode = newPricingMode;

        await service.save();

        const populated = await service.populate([
            { path: "coverImage" },
            { path: "images" },
            { path: "items.image" },
            { path: "hotelId" },
        ]);

        return res.status(200).json({
            message: "Service updated successfully",
            service: populated,
            data: populated,
        });
    } catch (error) {
        console.error("UPDATE SERVICE ERROR:", error);
        next(error);
    }
};

// ----------------------
// Update Service Status (Admin)
// ----------------------
export const updateServiceStatus: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { status } = req.body;

        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid service ID" });
        }

        if (!status || !SERVICE_STATUSES.includes(status)) {
            return res.status(400).json({
                message: `Status is required and must be one of: ${SERVICE_STATUSES.join(", ")}`,
            });
        }

        const service = await Service.findByIdAndUpdate(
            id,
            { $set: { status } },
            { new: true, runValidators: true }
        )
            .populate("coverImage")
            .populate("images")
            .populate("items.image")
            .populate("hotelId");

        if (!service) {
            return res.status(404).json({ message: "Service not found" });
        }

        return res.status(200).json({
            message: `Service status updated to ${status}`,
            service,
            data: service,
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Delete or Archive Service (Admin)
// ----------------------
export const deleteService: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid service ID" });
        }

        const service = await Service.findById(id);
        if (!service) {
            return res.status(404).json({ message: "Service not found" });
        }

        // Data integrity check: check if any service bookings reference this service
        const bookingsCount = await ServiceBooking.countDocuments({ service: id });

        if (bookingsCount > 0) {
            // Cannot permanently delete because historical bookings reference it -> set to inactive
            service.status = "inactive";
            await service.save();

            return res.status(200).json({
                message: `Service has ${bookingsCount} existing booking(s). It has been safely archived and marked as inactive to protect historical booking records.`,
                action: "archived",
                service,
                data: service,
            });
        }

        // No bookings reference it -> safe to permanently delete
        await Service.findByIdAndDelete(id);

        return res.status(200).json({
            message: "Service deleted successfully",
            action: "deleted",
            id,
            data: { id },
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Embedded Items Management
// ----------------------
export const addServiceItem: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { name, description, image, price, isActive, isAvailable } = req.body;

        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid service ID" });
        }

        if (!name || typeof name !== "string" || !name.trim()) {
            return res.status(400).json({ message: "Item name is required." });
        }

        const service = await Service.findById(id);
        if (!service) {
            return res.status(404).json({ message: "Service not found" });
        }

        let itemUploadId: Types.ObjectId | undefined = undefined;
        if (image) {
            const extractedImgId = extractUploadId(image);
            if (extractedImgId) {
                if (!mongoose.isValidObjectId(extractedImgId)) {
                    return res.status(400).json({ message: "Invalid image upload ID format." });
                }
                const exists = await Upload.findById(extractedImgId);
                if (!exists) {
                    return res.status(400).json({ message: `Upload with ID "${extractedImgId}" does not exist.` });
                }
                itemUploadId = new Types.ObjectId(extractedImgId);
            }
        }

        const effectiveActive = isActive !== undefined ? Boolean(isActive) : (isAvailable !== undefined ? Boolean(isAvailable) : true);

        const newItem = {
            _id: new Types.ObjectId(),
            name: name.trim(),
            description: description?.trim(),
            image: itemUploadId,
            price: typeof price === "number" ? price : 0,
            isActive: effectiveActive,
        };

        service.items = service.items || [];
        service.items.push(newItem as any);
        await service.save();

        const populated = await service.populate([
            { path: "coverImage" },
            { path: "images" },
            { path: "items.image" },
            { path: "hotelId" },
        ]);

        const addedItem = populated.items?.find((i: any) => i._id.toString() === newItem._id.toString()) || newItem;

        return res.status(201).json({
            message: "Item added to service successfully",
            item: addedItem,
            service: populated,
            data: populated,
        });
    } catch (error) {
        next(error);
    }
};

export const updateServiceItem: RequestHandler = async (req, res, next) => {
    try {
        const { id, itemId } = req.params;
        const { name, description, image, price, isActive } = req.body;

        if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(itemId)) {
            return res.status(400).json({ message: "Invalid service or item ID" });
        }

        const service = await Service.findById(id);
        if (!service) {
            return res.status(404).json({ message: "Service not found" });
        }

        const item = service.items?.find((i: any) => i._id.toString() === itemId);
        if (!item) {
            return res.status(404).json({ message: "Service item not found" });
        }

        if (name) item.name = name.trim();
        if (description !== undefined) item.description = description?.trim();
        if (image !== undefined) {
            if (image === null || image === "") {
                item.image = undefined;
            } else {
                const imgId = extractUploadId(image);
                if (!imgId || !mongoose.isValidObjectId(imgId)) {
                    return res.status(400).json({ message: "Invalid image upload ID format." });
                }
                const exists = await Upload.findById(imgId);
                if (!exists) {
                    return res.status(400).json({ message: `Upload with ID "${imgId}" does not exist.` });
                }
                item.image = new Types.ObjectId(imgId) as any;
            }
        }
        if (price !== undefined) {
            if (typeof price !== "number" || price < 0) {
                return res.status(400).json({ message: "Item price must be a valid number >= 0" });
            }
            item.price = price;
        }
        if (isActive !== undefined) item.isActive = Boolean(isActive);

        await service.save();

        const populated = await service.populate([
            { path: "coverImage" },
            { path: "images" },
            { path: "items.image" },
            { path: "hotelId" },
        ]);

        const updatedItem = populated.items?.find((i: any) => i._id.toString() === itemId) || item;

        return res.status(200).json({
            message: "Service item updated successfully",
            item: updatedItem,
            service: populated,
            data: populated,
        });
    } catch (error) {
        next(error);
    }
};

export const toggleServiceItemStatus: RequestHandler = async (req, res, next) => {
    try {
        const { id, itemId } = req.params;
        const { isActive, isAvailable } = req.body;

        if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(itemId)) {
            return res.status(400).json({ message: "Invalid service or item ID" });
        }

        const service = await Service.findById(id);
        if (!service) {
            return res.status(404).json({ message: "Service not found" });
        }

        const item = service.items?.find((i: any) => i._id.toString() === itemId);
        if (!item) {
            return res.status(404).json({ message: "Service item not found" });
        }

        const newActive = isActive !== undefined ? Boolean(isActive) : (isAvailable !== undefined ? Boolean(isAvailable) : !item.isActive);
        item.isActive = newActive;
        await service.save();

        const populated = await service.populate([
            { path: "coverImage" },
            { path: "images" },
            { path: "items.image" },
            { path: "hotelId" },
        ]);

        const updatedItem = populated.items?.find((i: any) => i._id.toString() === itemId) || item;

        return res.status(200).json({
            message: `Service item ${item.isActive ? "activated" : "deactivated"} successfully`,
            item: updatedItem,
            service: populated,
            data: populated,
        });
    } catch (error) {
        next(error);
    }
};

export const removeServiceItem: RequestHandler = async (req, res, next) => {
    try {
        const { id, itemId } = req.params;

        if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(itemId)) {
            return res.status(400).json({ message: "Invalid service or item ID" });
        }

        const service = await Service.findById(id);
        if (!service) {
            return res.status(404).json({ message: "Service not found" });
        }

        const itemIndex = service.items?.findIndex((i: any) => i._id.toString() === itemId);
        if (itemIndex === undefined || itemIndex === -1) {
            return res.status(404).json({ message: "Service item not found" });
        }

        service.items?.splice(itemIndex, 1);
        await service.save();

        const populated = await service.populate([
            { path: "coverImage" },
            { path: "images" },
            { path: "items.image" },
            { path: "hotelId" },
        ]);

        return res.status(200).json({
            message: "Service item removed successfully",
            service: populated,
            data: populated,
        });
    } catch (error) {
        next(error);
    }
};
