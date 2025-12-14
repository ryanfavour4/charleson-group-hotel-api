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
            image,
            maxCapacity,
            deliverable,
            pricePerHour,
            pricePerDay,
            items = [],
        } = req.body;

        if (!serviceType || !name || !image) {
            return res.status(400).json({
                message: "Missing required fields",
            });
        }

        const hotel = await getOrCreateDefaultHotel();

        // --- validate service image ---
        if (!mongoose.isValidObjectId(image)) {
            return res
                .status(400)
                .json({ message: "Invalid service image ID" });
        }

        const serviceImage = await Upload.findById(image);
        if (!serviceImage) {
            return res.status(400).json({ message: "Service image not found" });
        }

        // --- validate item images ---
        const itemImageIds = items.map((i: any) => i.image).filter(Boolean);
        console.log(itemImageIds, "ITEMIMAGEIDS");

        if (itemImageIds.length > 0) {
            const invalidIds = itemImageIds.filter(
                (id: string) => !mongoose.isValidObjectId(id)
            );

            if (invalidIds.length > 0) {
                return res.status(400).json({
                    message: "Invalid item image IDs",
                    invalidIds,
                });
            }

            const existingUploads = await Upload.find({
                _id: { $in: itemImageIds },
            });

            if (existingUploads.length !== itemImageIds.length) {
                return res.status(400).json({
                    message: "One or more item images do not exist",
                });
            }
        }

        const service = await Service.create({
            hotelId: hotel._id,
            serviceType,
            name,
            description,
            image,
            maxCapacity,
            deliverable,
            pricePerHour,
            pricePerDay,
            items,
        });

        const populated = await service.populate([
            { path: "image" },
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
            image,
            maxCapacity,
            deliverable,
            pricePerHour,
            pricePerDay,
            items,
            isActive,
        } = req.body;

        // --- image validation ---
        if (image) {
            if (!mongoose.isValidObjectId(image)) {
                return res
                    .status(400)
                    .json({ message: "Invalid service image ID" });
            }

            const exists = await Upload.findById(image);
            if (!exists) {
                return res
                    .status(400)
                    .json({ message: "Service image not found" });
            }

            service.image = image;
        }

        // --- item image validation ---
        if (items) {
            const itemImageIds = items.map((i: any) => i.image).filter(Boolean);

            if (itemImageIds.length > 0) {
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
            { path: "image" },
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
