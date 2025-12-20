import Service from "#src/models/service";
import Upload from "#src/models/upload";
import { RequestHandler } from "express";
import mongoose, { Types } from "mongoose";
import { getOrCreateDefaultHotel } from "../hotel";

export const createService: RequestHandler = async (req, res, next) => {
    try {
        const {
            serviceType,
            name,
            description,
            images = [],
            maxCapacity,
            deliverable,
            pricePerHour,
            pricePerDay,
            items = [],
        } = req.body;

        // --- BASIC VALIDATION ---
        if (
            !serviceType ||
            !name ||
            !Array.isArray(images) ||
            images.length === 0
        ) {
            return res.status(400).json({
                message:
                    "serviceType, name, and at least one image are required",
            });
        }

        const hotel = await getOrCreateDefaultHotel();

        /**
         * ==========================
         * VALIDATE SERVICE IMAGES
         * ==========================
         */
        const invalidImageIds = images.filter(
            (id: string) => !mongoose.isValidObjectId(id)
        );

        if (invalidImageIds.length > 0) {
            return res.status(400).json({
                message: "Invalid service image IDs",
                invalidImageIds,
            });
        }

        const existingImages = await Upload.find({
            _id: { $in: images },
        });

        if (existingImages.length !== images.length) {
            return res.status(400).json({
                message: "One or more service images do not exist",
            });
        }

        /**
         * ==========================
         * VALIDATE ITEM IMAGES
         * ==========================
         */
        const itemImageIds = items
            .map((item: any) => item.image)
            .filter(Boolean);

        if (itemImageIds.length > 0) {
            const invalidItemImages = itemImageIds.filter(
                (id: string) => !mongoose.isValidObjectId(id)
            );

            if (invalidItemImages.length > 0) {
                return res.status(400).json({
                    message: "Invalid item image IDs",
                    invalidItemImages,
                });
            }

            const existingItemImages = await Upload.find({
                _id: { $in: itemImageIds },
            });

            if (existingItemImages.length !== itemImageIds.length) {
                return res.status(400).json({
                    message: "One or more item images do not exist",
                });
            }
        }

        /**
         * ==========================
         * CREATE SERVICE
         * ==========================
         */
        const service = await Service.create({
            hotelId: hotel._id,
            serviceType,
            name,
            description,
            images,
            maxCapacity,
            deliverable,
            pricePerHour,
            pricePerDay,
            items,
        });

        const populated = await service.populate([
            { path: "images" },
            { path: "items.image" },
            { path: "hotelId" },
        ]);

        return res.status(201).json({
            message: "Service created successfully",
            data: populated,
        });
    } catch (error) {
        console.error("CREATE SERVICE ERROR:", error);
        next(error);
    }
};

export const getServices: RequestHandler = async (req, res, next) => {
    try {
        const { hotelId, page = 1, limit = 50 } = req.query;

        const query: any = {};
        if (hotelId) query.hotelId = hotelId;

        const skip = (Number(page) - 1) * Number(limit);

        const services = await Service.find(query)
            .populate("image")
            .populate("items.image")
            .populate("hotelId")
            .skip(skip)
            .limit(Number(limit))
            .lean();

        const total = await Service.countDocuments(query);

        return res.status(200).json({
            message: "Services fetched successfully",
            data: services,
            pagination: {
                page: Number(page),
                limit: Number(limit),
                totalDbRecord: total,
                totalPages: Math.ceil(total / Number(limit)),
            },
        });
    } catch (error) {
        next(error);
    }
};

export const getServiceById: RequestHandler = async (req, res, next) => {
    const { id } = req.params;

    if (!Types.ObjectId.isValid(id)) {
        return res.status(400).json({ message: "Invalid service ID" });
    }

    try {
        const service = await Service.findById(id)
            .populate("image")
            .populate("items.image")
            .populate("hotelId")
            .lean();

        if (!service) {
            return res.status(404).json({
                message: "Service not found",
            });
        }

        return res.status(200).json({
            message: "Service fetched successfully",
            data: service,
        });
    } catch (error) {
        next(error);
    }
};

export const updateService: RequestHandler = async (req, res, next) => {
    const { id } = req.params;

    if (!Types.ObjectId.isValid(id)) {
        return res.status(400).json({ message: "Invalid service ID" });
    }

    try {
        const service = await Service.findById(id);
        if (!service) {
            return res.status(404).json({ message: "Service not found" });
        }

        const {
            serviceType,
            name,
            description,
            images,
            maxCapacity,
            deliverable,
            pricePerHour,
            pricePerDay,
            items,
            isActive,
        } = req.body;

        // --- service images ---
        if (images) {
            const invalidIds = images.filter(
                (id: string) => !mongoose.isValidObjectId(id)
            );

            if (invalidIds.length) {
                return res.status(400).json({
                    message: "Invalid service image IDs",
                    invalidIds,
                });
            }

            const uploads = await Upload.find({ _id: { $in: images } });
            if (uploads.length !== images.length) {
                return res.status(400).json({
                    message: "One or more service images do not exist",
                });
            }

            service.images = images;
        }

        // --- item images ---
        if (items) {
            const itemImageIds = items.map((i: any) => i.image).filter(Boolean);

            if (itemImageIds.length) {
                const existing = await Upload.find({
                    _id: { $in: itemImageIds },
                });

                if (existing.length !== itemImageIds.length) {
                    return res.status(400).json({
                        message: "One or more item images do not exist",
                    });
                }
            }

            service.items = items;
        }

        if (serviceType) service.serviceType = serviceType;
        if (name) service.name = name;
        if (description !== undefined) service.description = description;
        if (maxCapacity !== undefined) service.maxCapacity = maxCapacity;
        if (typeof deliverable === "boolean") service.deliverable = deliverable;
        if (pricePerHour !== undefined) service.pricePerHour = pricePerHour;
        if (pricePerDay !== undefined) service.pricePerDay = pricePerDay;
        if (typeof isActive === "boolean") service.isActive = isActive;

        await service.save(); // triggers pricing validation

        const populated = await service.populate([
            { path: "images" },
            { path: "items.image" },
            { path: "hotelId" },
        ]);

        return res.status(200).json({
            message: "Service updated successfully",
            data: populated,
        });
    } catch (error) {
        console.error("UPDATE SERVICE ERROR:", error);
        next(error);
    }
};

export const disableService: RequestHandler = async (req, res, next) => {
    const { id } = req.params;

    if (!Types.ObjectId.isValid(id)) {
        return res.status(400).json({ message: "Invalid service ID" });
    }

    try {
        const service = await Service.findById(id);
        if (!service) {
            return res.status(404).json({ message: "Service not found" });
        }

        service.isActive = false;
        await service.save();

        return res.status(200).json({
            message: "Service disabled successfully",
        });
    } catch (error) {
        next(error);
    }
};
