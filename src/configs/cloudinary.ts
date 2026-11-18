import { getEnv } from "#src/utils/env";
import { v2 as cloudinary, UploadApiResponse } from "cloudinary";

type TCloudinaryUploadOptions = {
    folder: string;
    public_id?: string;
    asset_id?: string;
    resource_type?: "auto" | "image" | "video" | "raw";
};

cloudinary.config({
    cloud_name: getEnv("CLOUDINARY_CLOUD_NAME"),
    api_key: getEnv("CLOUDINARY_API_KEY"),
    api_secret: getEnv("CLOUDINARY_API_SECRET"),
    secure: true,
});

export function uploadBufferToCloudinary(
    buffer: Buffer,
    {
        folder,
        public_id,
        asset_id,
        resource_type = "auto",
    }: TCloudinaryUploadOptions,
): Promise<UploadApiResponse> {
    const uploadOptionsSettings = {
        folder,
        public_id,
        asset_id,
        resource_type,
        overwrite: false,
    };

    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            uploadOptionsSettings,
            (err, result) => {
                if (err) return reject(err);
                resolve(result as UploadApiResponse);
            },
        );

        stream.on("error", (err) => {
            reject(err);
        });

        stream.end(buffer);
    });
}

export async function deleteFromCloudinary(
    publicId: string,
    resourceType: "image" | "video" | "raw" | "auto" = "image",
) {
    return await cloudinary.uploader.destroy(publicId, {
        resource_type: resourceType,
    });
}

export default cloudinary;
