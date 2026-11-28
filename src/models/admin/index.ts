import { IAdmin } from "#src/types/admin.model";
import bcrypt from "bcryptjs";
import { Schema, model } from "mongoose";

/**
 * Document type that extends IAdmin and includes the instance method.
 */
export interface IAdminDocument extends IAdmin, Document {
    comparePassword(password: string): Promise<boolean>;
}

const adminSchema = new Schema<IAdminDocument>(
    {
        email: { type: String, required: true, unique: true },
        userId: { type: String, required: true, unique: true },
        password: { type: String, select: false },
        fullName: { type: String, required: true },
        avatar: {
            type: Schema.Types.ObjectId,
            ref: "Upload",
        },
        country: { type: String },
        emailVerified: { type: Boolean, default: false },
        phone: { type: String },
        addedBy: {
            type: Schema.Types.ObjectId, // points to another Admin document
            ref: "Admin",
        },
        verifyToken: { type: String },
        verifyTokenExpiry: { type: Date },
        resetCode: { type: String },
        resetCodeExpires: { type: Date },
        lastLogin: { type: Date }, // optional field to track last login time
        lastLoginIp: { type: String }, // optional field to track last login IP address
        status: {
            type: String,
            enum: ["active", "suspended", "inactive"],
            default: "active",
        },
        role: {
            type: String,
            enum: ["staff", "admin", "super-admin"], // only these 3 values allowed
            default: "staff", // default role
        },
        isFirstAdmin: {
            type: Boolean,
            unique: true,
            sparse: true,
        },
    },
    { timestamps: true },
);

// Hash password before saving
adminSchema.pre("save", async function (next) {
    if (!this.isModified("password") || !this.password) return next();
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
});

// Method to compare password
adminSchema.methods.comparePassword = function (password: string) {
    return bcrypt.compare(password, this.password);
};

export default model<IAdminDocument>("Admin", adminSchema);
