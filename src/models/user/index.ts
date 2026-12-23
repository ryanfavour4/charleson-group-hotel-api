import { IUser } from "#src/types/user.model";
import bcrypt from "bcryptjs";
import { Schema, model } from "mongoose";

/**
 * Document type that extends IUser and includes the instance method.
 */
export interface IUserDocument extends IUser, Document {
    comparePassword(password: string): Promise<boolean>;
}

const userSchema = new Schema<IUserDocument>(
    {
        email: { type: String, required: true, unique: true },
        userId: { type: String, required: true, unique: true },
        password: { type: String, select: false },
        fullName: { type: String, required: true },
        avatar: { type: String },
        avatarUploadId: {
            type: Schema.Types.ObjectId, // points to another Upload document
            ref: "Upload",
            default: null,
        },
        gender: { type: String },
        dateOfBirth: { type: Date },
        address: { type: String },
        postalCode: { type: String },
        country: { type: String },
        emailVerified: { type: Boolean, default: false },
        isActive: { type: Boolean, default: true },
        kycStatus: {
            status: {
                type: String,
                enum: ["empty", "pending", "approved", "rejected"],
                default: "empty",
            },
            fullname: { type: String },
            nationality: { type: String },
            documentType: { type: String },
            documentNumber: { type: String },
            documentPhoto: {
                type: Schema.Types.ObjectId,
                ref: "Upload",
                default: null,
            },
            selfiePhoto: {
                type: Schema.Types.ObjectId,
                ref: "Upload",
                default: null,
            },
            rejectedReason: { type: String },
            updatedAt: { type: Date, default: Date.now },
        },
        phone: { type: String },
        googleId: { type: String },
        referredBy: { type: String },
        referralCount: {
            type: Number,
            default: 0,
        },
        wallet: {
            bonus: { type: Number, default: 0 },
        },
        verifyToken: { type: String },
        verifyTokenExpiry: { type: Date },
        resetCode: { type: String },
        resetCodeExpires: { type: Date },
        lastLogin: { type: Date }, // optional field to track last login time
        lastLoginIp: { type: String }, // optional field to track last login IP address
        role: {
            type: String,
            enum: ["user", "staff", "admin"], // only these 3 values allowed
            default: "user", // default role
        },
        wishlist: {
            type: [{ type: Schema.Types.ObjectId, ref: "RoomType" }],
            default: [],
        },
    },
    { timestamps: true }
);

// Hash password before saving
userSchema.pre("save", async function (next) {
    if (!this.isModified("password") || !this.password) return next();
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
});

// Method to compare password
userSchema.methods.comparePassword = function (password: string) {
    return bcrypt.compare(password, this.password);
};

userSchema.virtual("finalAvatar").get(function () {
    const upload: any = this.avatarUploadId;
    if (upload && upload.url) {
        return upload.url;
    }
    return this.avatar;
});

userSchema.set("toJSON", {
    virtuals: true,
    transform: function (doc, ret) {
        ret.avatar = ret.finalAvatar;
        delete ret.finalAvatar;
        return ret;
    },
});

userSchema.set("toObject", {
    virtuals: true,
    transform: function (doc, ret) {
        ret.avatar = ret.finalAvatar;
        delete ret.finalAvatar;
        return ret;
    },
});

export default model<IUserDocument>("User", userSchema);
