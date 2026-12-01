import Admin from "#src/models/admin";
import mongoose from "mongoose";
import { Request, RequestHandler } from "express";
import genId from "#src/utils/nanoid";
import { generateAdminToken } from "#src/utils/jwt";

export const createFirstAdmin: RequestHandler = async (req, res, next) => {
    const session = await Admin.startSession();
    session.startTransaction();

    try {
        // Fast pre-check: ensure database contains zero administrators
        const adminCount = await Admin.countDocuments().session(session);
        if (adminCount > 0) {
            await session.abortTransaction();
            return res.status(403).json({
                message:
                    "Initial setup has already been completed. Administrator accounts already exist.",
            });
        }

        const { fullName, email, password, role } = req.body || {};

        if (!fullName || !email || !password) {
            await session.abortTransaction();
            return res.status(422).json({
                message: "Full name, email, and password are required.",
            });
        }

        const normalizedEmail = email.toLowerCase().trim();
        const assignedRole = role || "super-admin";
        const validRoles = ["staff", "admin", "super-admin"];
        if (!validRoles.includes(assignedRole)) {
            await session.abortTransaction();
            return res.status(400).json({
                message:
                    "Invalid role. Must be 'staff', 'admin', or 'super-admin'.",
            });
        }

        const firstAdmin = new Admin({
            fullName: fullName.trim(),
            email: normalizedEmail,
            userId: genId(),
            password,
            role: assignedRole,
            emailVerified: true,
            isFirstAdmin: true,
        });

        await firstAdmin.save({ session });
        await session.commitTransaction();

        const token = generateAdminToken({
            id: firstAdmin._id,
            email: firstAdmin.email,
            fullName: firstAdmin.fullName,
            userId: firstAdmin.userId,
            role: firstAdmin.role,
        });

        const plainAdmin = firstAdmin.toObject();
        delete plainAdmin.password;

        console.log("First admin created!");
        return res.status(201).json({
            message: "First admin created!",
            user: plainAdmin,
            token: token,
        });
    } catch (error: any) {
        await session.abortTransaction();
        if (error?.code === 11000) {
            return res.status(403).json({
                message:
                    "Initial setup has already been completed. Administrator accounts already exist.",
            });
        }
        next(error);
    } finally {
        session.endSession();
    }
};

export const loginAdmin: RequestHandler = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password)
            return res
                .status(422)
                .json({ message: "Email & password required" });

        // Select password because schema hides it by default
        const admin = await Admin.findOne({ email })
            .select("+password")
            .populate({
                path: "avatar",
            })
            .populate({
                path: "addedBy",
                select: "fullName role userId _id", // <<–– return only the needed fields
            });

        if (!admin) return res.status(404).json({ message: "Admin not found" });

        const isMatch = await admin.comparePassword(password);
        if (!isMatch)
            return res.status(401).json({ message: "Invalid credentials" });

        // Generate token
        const token = generateAdminToken({
            id: admin._id,
            email: admin.email,
            fullName: admin.fullName,
            role: admin.role,
            userId: admin.userId,
        });

        // remove password from returned admin
        const safeAdmin = admin.toObject();
        delete safeAdmin.password;

        return res.status(200).json({
            message: "Admin Login successful",
            admin: safeAdmin,
            token,
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: "Server error" });
    }
};

export const createNewAdmin: RequestHandler = async (req, res, next) => {
    try {
        const { fullName, email, password, role } = req.body || {};

        if (!fullName || !email || !password || !role) {
            return res.status(422).json({
                message: "Full name, email, password, and role are required",
            });
        }

        const validRoles = ["staff", "admin", "super-admin"];
        if (!validRoles.includes(role)) {
            return res.status(400).json({
                message:
                    "Invalid role. Must be 'staff', 'admin', or 'super-admin'.",
            });
        }

        const currentAdmin = (req as any).admin;
        if (!currentAdmin) {
            return res.status(401).json({ message: "Not authenticated" });
        }

        // Enforce role hierarchy on backend:
        // Only Super Admins may create another Super Admin
        if (role === "super-admin" && currentAdmin.role !== "super-admin") {
            return res.status(403).json({
                message: "Only Super Admins may create Super Admin accounts.",
            });
        }

        // Staff accounts cannot create administrators
        if (currentAdmin.role === "staff") {
            return res.status(403).json({
                message:
                    "Staff accounts do not have permission to create administrators.",
            });
        }

        const normalizedEmail = email.toLowerCase().trim();
        const exists = await Admin.findOne({ email: normalizedEmail });
        if (exists) {
            return res.status(409).json({
                message: "An admin staff with this email already exists",
            });
        }

        const newAdmin = new Admin({
            fullName: fullName.trim(),
            email: normalizedEmail,
            password,
            role,
            userId: genId(),
            addedBy: currentAdmin?.id || currentAdmin?._id,
            emailVerified: true,
        });

        await newAdmin.save();

        const safeAdmin = newAdmin.toObject();
        delete safeAdmin.password;

        return res.status(201).json({
            message: "New admin \n staff created successfully",
            admin: safeAdmin,
        });
    } catch (err) {
        next(err);
    }
};

export const updateAdmin: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res
                .status(400)
                .json({ message: "Invalid admin ID format." });
        }

        const targetAdmin = await Admin.findById(id);
        if (!targetAdmin) {
            return res.status(404).json({ message: "Admin not found" });
        }

        const currentAdmin = (req as any).admin;
        if (!currentAdmin) {
            return res.status(401).json({ message: "Not authenticated" });
        }

        const currentAdminId =
            currentAdmin?.id || currentAdmin?._id?.toString();
        const isSelf = currentAdminId === id;
        const isSuperAdmin = currentAdmin.role === "super-admin";

        const { fullName, email, role, status, phone, country, avatar } =
            req.body || {};

        // 1. Role Modification Authorization Check: Strictly Super Admin Only
        if (role !== undefined) {
            if (!isSuperAdmin) {
                return res.status(403).json({
                    message:
                        "Only Super Admins may modify administrator roles.",
                });
            }

            const validRoles = ["staff", "admin", "super-admin"];
            if (!validRoles.includes(role)) {
                return res.status(400).json({
                    message:
                        "Invalid role. Must be 'staff', 'admin', or 'super-admin'.",
                });
            }

            // Self-demotion guard: Sole Super Admin cannot demote themselves
            if (isSelf && role !== "super-admin") {
                const activeSuperAdmins = await Admin.countDocuments({
                    role: "super-admin",
                    status: "active",
                });
                if (activeSuperAdmins <= 1) {
                    return res.status(400).json({
                        message:
                            "Cannot demote the sole active Super Admin account.",
                    });
                }
            }

            targetAdmin.role = role;
        }

        // 2. Status Modification Authorization Check: Strictly Super Admin Only
        if (status !== undefined) {
            if (!isSuperAdmin) {
                return res.status(403).json({
                    message:
                        "Only Super Admins may modify administrator account status.",
                });
            }

            const validStatuses = ["active", "suspended", "inactive"];
            if (!validStatuses.includes(status)) {
                return res.status(400).json({
                    message:
                        "Invalid status. Must be 'active', 'suspended', or 'inactive'.",
                });
            }

            // Self-deactivation guard: Sole Super Admin cannot deactivate/suspend themselves
            if (isSelf && status !== "active") {
                const activeSuperAdmins = await Admin.countDocuments({
                    role: "super-admin",
                    status: "active",
                });
                if (activeSuperAdmins <= 1) {
                    return res.status(400).json({
                        message:
                            "Cannot deactivate or suspend the sole active Super Admin account.",
                    });
                }
            }

            targetAdmin.status = status;
        }

        // 3. Profile Modification Hierarchy Check:
        // Staff may ONLY update their own profile.
        // Ordinary Admins may update their own profile, or basic info for staff. They cannot update other admins or super-admins.
        if (!isSuperAdmin && !isSelf) {
            if (currentAdmin.role === "staff") {
                return res.status(403).json({
                    message: "Staff members may only update their own profile.",
                });
            }

            if (currentAdmin.role === "admin") {
                if (
                    targetAdmin.role === "admin" ||
                    targetAdmin.role === "super-admin"
                ) {
                    return res.status(403).json({
                        message:
                            "Admins cannot modify other admin or super-admin accounts.",
                    });
                }
            }
        }

        // 4. Validate & Apply Permitted Profile Fields
        if (fullName !== undefined) {
            if (typeof fullName !== "string" || !fullName.trim()) {
                return res
                    .status(400)
                    .json({ message: "Full name must be a non-empty string." });
            }
            targetAdmin.fullName = fullName.trim();
        }

        if (email !== undefined) {
            const normalizedEmail = email.toLowerCase().trim();
            if (!normalizedEmail || !/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
                return res
                    .status(400)
                    .json({ message: "Invalid email format." });
            }

            if (normalizedEmail !== targetAdmin.email) {
                const emailTaken = await Admin.findOne({
                    email: normalizedEmail,
                    _id: { $ne: targetAdmin._id },
                });
                if (emailTaken) {
                    return res.status(409).json({
                        message:
                            "An administrator with this email already exists.",
                    });
                }
                targetAdmin.email = normalizedEmail;
            }
        }

        if (phone !== undefined) {
            targetAdmin.phone = typeof phone === "string" ? phone.trim() : "";
        }

        if (country !== undefined) {
            targetAdmin.country =
                typeof country === "string" ? country.trim() : "";
        }

        if (avatar !== undefined) {
            if (avatar && mongoose.isValidObjectId(avatar)) {
                targetAdmin.avatar = avatar;
            } else if (avatar === null || avatar === "") {
                targetAdmin.avatar = undefined;
            }
        }

        // Explicitly prevent modification of protected/forbidden fields:
        // password, userId, emailVerified, addedBy, isFirstAdmin, _id cannot be modified via updateAdmin.

        await targetAdmin.save();

        const safeAdmin = targetAdmin.toObject();
        delete safeAdmin.password;

        return res.status(200).json({
            message: "Admin updated successfully",
            admin: safeAdmin,
        });
    } catch (error) {
        next(error);
    }
};

export const getAdminUserMe: RequestHandler = async (req: Request, res) => {
    return res.status(200).json({
        admin: req.admin,
    });
};

export const getAllAdmins: RequestHandler = async (req, res, next) => {
    try {
        let { page = 1, limit = 50 } = req.query;

        const pageNum = Number(page);
        const limitNum = Number(limit);
        const skip = (pageNum - 1) * limitNum;

        const [admins, totalDbRecord] = await Promise.all([
            Admin.find({})
                .select("-password") // never return password
                .populate({
                    path: "addedBy",
                    select: "fullName role userId _id",
                })
                .populate({
                    path: "avatar",
                })
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limitNum)
                .lean(),

            Admin.countDocuments(),
        ]);

        return res.status(200).json({
            message: "Admins retrieved successfully",
            pagination: {
                page: pageNum,
                limit: limitNum,
                totalDbRecord,
                totalPages: Math.ceil(totalDbRecord / limitNum),
            },
            admins,
        });
    } catch (error) {
        next(error);
    }
};

export const getAdminById: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;

        const admin = await Admin.findById(id)
            .select("-password")
            .populate({
                path: "addedBy",
                select: "fullName role userId _id",
            })
            .populate({
                path: "avatar",
                select: "url fileName mimeType",
            })
            .lean();

        if (!admin) {
            return res.status(404).json({
                message: "Admin not found",
            });
        }

        return res.status(200).json({
            message: "Admin retrieved successfully",
            admin,
        });
    } catch (error) {
        next(error);
    }
};

export const deleteAdmin: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;
        const currentAdmin = req.admin;
        const currentAdminId =
            currentAdmin?.id || currentAdmin?._id?.toString();

        // 0. Ensure admin is authenticated
        if (!currentAdmin) {
            return res.status(401).json({ message: "Not authenticated" });
        }

        // 1. Prevent self-deletion (Safety check)
        if (id === currentAdminId) {
            return res.status(403).json({
                message:
                    "You cannot delete your own account. Please contact a Super Admin.",
            });
        }

        // 2. Fetch the target account to inspect role before deleting
        const adminToDelete = await Admin.findById(id);
        if (!adminToDelete) {
            return res.status(404).json({
                message: "Admin not found",
            });
        }

        // 3. Prevent deleting Super Admin accounts
        if (adminToDelete.role === "super-admin") {
            return res.status(403).json({
                message: "Super Admin accounts cannot be deleted.",
            });
        }

        // 4. Role-based authorisation: An admin cannot arbitrarily delete other administrative accounts
        if (currentAdmin.role === "admin") {
            if (adminToDelete.role === "admin") {
                return res.status(403).json({
                    message:
                        "Admins cannot delete other admin accounts. Only a Super Admin can perform this action.",
                });
            }
            // Admin can manage/delete staff
        } else if (currentAdmin.role !== "super-admin") {
            return res.status(403).json({
                message: "You do not have permission to delete accounts.",
            });
        }

        // 5. Delete target account
        await Admin.findByIdAndDelete(id);

        return res.status(200).json({
            message: "Admin deleted successfully",
            deletedId: id,
        });
    } catch (error) {
        next(error);
    }
};

export const changeAdminPassword: RequestHandler = async (req, res, next) => {
    try {
        const adminId = req.admin?.id || req.admin?._id;
        if (!adminId) {
            return res.status(401).json({ message: "Not authenticated" });
        }
        const { currentPassword, newPassword } = req.body;

        if (!currentPassword || !newPassword) {
            return res.status(400).json({
                message: "Current password and new password are required",
            });
        }

        if (newPassword.length < 8) {
            return res.status(400).json({
                message: "New password must be at least 8 characters",
            });
        }

        const admin = await Admin.findById(adminId).select("+password");
        if (!admin) {
            return res.status(404).json({ message: "Admin not found" });
        }

        const isMatch = await admin.comparePassword(currentPassword);
        if (!isMatch) {
            return res.status(400).json({
                message: "Current password is incorrect",
            });
        }

        // Assign plain password; adminSchema pre-save hook will hash it automatically
        admin.password = newPassword;
        await admin.save();

        return res.status(200).json({
            message: "Password changed successfully",
        });
    } catch (error) {
        next(error);
    }
};
