import jwt from "jsonwebtoken";
import {
    deleteFromCloudinary,
    uploadBufferToCloudinary,
} from "#src/configs/cloudinary";
import Upload from "#src/models/upload";
import { getEnv } from "#src/utils/env";
import genId from "#src/utils/nanoid";
import {
    allowedMime,
    resolveUploadFolder,
} from "#src/utils/resolve-upload-folder";
import { Request, RequestHandler, Response } from "express";
import mongoose from "mongoose";

/**
 * Accepts: multipart/form-data
 * - files[] (one or many)
 * - type (string) REQUIRED e.g. "room-image", "room-video", "profile", "kyc-document"
 * - ownerId (optional) -> used for folder grouping and owner link in DB
 *
 * Validates mime types per type, uploads each file to Cloudinary in the resolved folder,
 * and saves a record in Upload collection. Returns array of saved Upload docs.
 */
export const uploadFiles = async (req: Request, res: Response) => {
    try {
        const files = (req.files as Express.Multer.File[]) || [];
        const ownerId = (req.user as any)?._id || (req.admin as any)?._id;
        const { type } = req.body;

        if (!type)
            return res.status(400).json({ message: "Upload type is required" });
        if (!files.length)
            return res.status(400).json({ message: "No files uploaded" });

        // Validate mime types for this type (if whitelist exists)
        const whitelist = allowedMime[type];
        if (whitelist) {
            for (const f of files) {
                if (!whitelist.includes(f.mimetype)) {
                    return res.status(422).json({
                        message: `Invalid file type for ${type}. Allowed: ${whitelist.join(
                            ", ",
                        )}`,
                        file: f.originalname,
                        mimetype: f.mimetype,
                    });
                }
            }
        }

        // Optional per-type size limits (example)
        for (const f of files) {
            if (type === "profile" && f.size > 5 * 1024 * 1024) {
                return res.status(422).json({
                    message: "Profile images must be <= 5MB",
                    file: f.originalname,
                });
            }
            if (type === "room-video" && f.size > 150 * 1024 * 1024) {
                return res.status(422).json({
                    message: "Room videos must be <= 150MB",
                    file: f.originalname,
                });
            }
        }

        const folder = resolveUploadFolder(type, ownerId);
        const results = [];

        for (const f of files) {
            // create stable asset id
            const assetId = genId();
            // choose public id for clarity
            const publicId = `${type}-${assetId}`;

            // ask cloudinary to auto-detect resource type
            const uploadRes = await uploadBufferToCloudinary(f.buffer, {
                folder,
                public_id: publicId,
                asset_id: assetId,
                resource_type: "auto",
            });

            // build payload to save to Mongo
            const payload = {
                url: uploadRes.secure_url,
                publicId: uploadRes.public_id,
                assetId: uploadRes.asset_id || assetId,
                type,
                resourceType: uploadRes.resource_type,
                ownerId: ownerId || null,
                ownerModel: req.user ? "User" : "Admin", // check for user not admin, the admin can be either a staff or admin by role (req.admin.role ["staff" | "admin"]).
            };

            const saved = await Upload.create(payload);
            const populated = await Upload.findById(saved._id).populate({
                path: "ownerId",
                select: "fullName email role",
            });

            results.push(populated);
        }

        return res
            .status(201)
            .json({ message: "Upload successful", uploads: results });
    } catch (err: any) {
        console.error("uploadFiles error:", err);
        return res
            .status(500)
            .json({ message: "Upload failed", error: err.message || err });
    }
};

export const getUploadedFilesById: RequestHandler = async (req, res, next) => {
    const id = req.params.id as string;
    console.log("ID OF FILE", id);
    try {
        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                message: "Invalid upload ID",
            });
        }

        const uploadData = await Upload.findById(id)
            .populate({
                path: "ownerId",
                select: "fullName email role",
            })
            .lean();

        if (!uploadData) {
            return res.status(404).json({ message: "Upload not found" });
        }

        return res.status(200).json({
            message: "Upload data fetched successfully",
            data: uploadData,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Deletes a file from both Cloudinary and the Database
 * URL Params: :id (The MongoDB _id of the upload)
 */
export const deleteUploadedFile: RequestHandler = async (req, res, next) => {
    const { id } = req.params;

    // Determine who is making the request
    const requesterId = (req.user as any)?._id || (req.admin as any)?._id;
    const isAdminOrStaff = !!req.admin;

    try {
        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({ message: "Invalid upload ID" });
        }

        const upload = await Upload.findById(id);

        if (!upload) {
            return res.status(404).json({ message: "File record not found" });
        }

        // --- Auth Check ---
        // If not an admin/staff, they must be the owner to delete
        if (
            !isAdminOrStaff &&
            upload.ownerId?.toString() !== requesterId?.toString()
        ) {
            return res.status(403).json({
                message:
                    "Unauthorized: You do not have permission to delete this file",
            });
        }

        // --- Cloudinary Deletion ---
        // We use the resourceType stored in the DB (image, video, etc.)
        const cloudRes = await deleteFromCloudinary(
            upload.publicId,
            upload.resourceType as any,
        );

        if (cloudRes.result !== "ok" && cloudRes.result !== "not_found") {
            return res.status(500).json({
                message: "Cloud provider failed to delete asset",
                details: cloudRes,
            });
        }

        // --- DB Deletion ---
        await Upload.findByIdAndDelete(id);

        return res.status(200).json({
            message: "File and record deleted successfully",
            id,
        });
    } catch (error) {
        console.error("deleteUploadedFile Error:", error);
        next(error);
    }
};
