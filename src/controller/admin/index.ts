import Admin from "#src/models/admin";
import { Request, RequestHandler } from "express";
import genId from "#src/utils/nanoid";
import { generateAdminToken } from "#src/utils/jwt";

export const createFirstAdmin: RequestHandler = async (req, res, next) => {
    try {
        const { fullName, email, password, role } = req?.body;

        const existingAdmin = await Admin.findOne({ email });
        if (existingAdmin)
            return res
                .status(409)
                .json({ message: "Starter Admin already exist" });

        const firstAdmin = new Admin({
            fullName,
            email,
            userId: genId(),
            password,
            role,
            emailVerified: true,
        });

        const token = generateAdminToken({
            id: firstAdmin._id,
            email: firstAdmin.email,
            fullName: firstAdmin.fullName,
            userId: firstAdmin.userId,
        });

        await firstAdmin.save(); // pre-save hook hashes password automatically

        const plainAdmin = firstAdmin.toObject();
        delete plainAdmin.password; // Don't leak password hash

        console.log("First admin created!");
        return res.status(201).json({
            message: "First admin created!",
            user: firstAdmin,
            token: token,
        });
    } catch (error) {
        next(error);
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
        const { fullName, email, password, role } = req.body;

        if (!fullName || !email || !password || !role) {
            return res.status(422).json({
                message: "Full name, email, password, and role are required",
            });
        }

        const exists = await Admin.findOne({ email });
        if (exists) {
            return res.status(409).json({
                message: "An admin staff with this email already exists",
            });
        }

        const newAdmin = new Admin({
            fullName,
            email,
            password,
            role, // e.g. "admin" | "staff"
            userId: genId(),
            addedBy: req.admin?.id,
            emailVerified: true, // since admin is creating them manually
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
        const { fullName, email, role, avatar } = req.body;

        const admin = await Admin.findById(id);

        if (!admin) {
            return res.status(404).json({
                message: "Admin not found",
            });
        }

        if (fullName) admin.fullName = fullName;
        if (email) admin.email = email;
        if (role) admin.role = role;
        if (avatar) admin.avatar = avatar;

        await admin.save();

        const safeAdmin = admin.toObject();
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
