export function resolveUploadFolder(type: string, ownerId?: string) {
    const base = "charleson-hotel";
    switch (type) {
        case "profile":
            return `${base}/profiles/${ownerId ?? "misc"}`;
        case "room-image":
            return `${base}/room-types/images/${ownerId ?? "misc"}`;
        case "room-video":
            return `${base}/room-types/videos/${ownerId ?? "misc"}`;
        case "room":
            return `${base}/rooms/${ownerId ?? "misc"}`;
        case "kyc-document":
            return `${base}/kyc-document/${ownerId ?? "misc"}`;
        case "kyc-document-image":
            return `${base}/kyc-document-image/${ownerId ?? "misc"}`;
        case "kyc-selfie-image":
            return `${base}/kyc-selfie/${ownerId ?? "misc"}`;
        case "hotel-logo":
            return `${base}/hotels/${ownerId ?? "misc"}`;
        case "service-image":
            return `${base}/services/images/${ownerId ?? "misc"}`;
        case "service-item-image":
            return `${base}/services/items/${ownerId ?? "misc"}`;
        case "chat-image":
            return `${base}/chat-images/${ownerId ?? "misc"}`;
        case "lost-found-image":
            return `${base}/lost-found/${ownerId ?? "misc"}`;
        default:
            return `${base}/misc/${ownerId ?? "misc"}`;
    }
}

export function detectAllowedChatImageFormat(
    buffer: Buffer,
): "jpeg" | "png" | "webp" | null {
    if (!buffer || buffer.length < 12) return null;

    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return "jpeg";
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
    ) {
        return "png";
    }

    // WebP: "RIFF" .... "WEBP"
    if (
        buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
        buffer.subarray(8, 12).toString("ascii") === "WEBP"
    ) {
        return "webp";
    }

    return null;
}

export const allowedMime: Record<string, string[]> = {
    profile: [
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/webp",
        "image/avif",
    ],
    "room-image": [
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/webp",
        "image/avif",
    ],
    "room-video": [
        "video/mp4",
        "video/quicktime",
        "video/webm",
        "video/x-msvideo",
    ],
    "kyc-document": ["application/pdf"],
    "kyc-document-image": ["image/jpeg", "image/jpg", "image/png"],
    "kyc-selfie-image": ["image/jpeg", "image/jpg", "image/png"],
    "hotel-logo": ["image/png", "image/jpg", "image/svg+xml", "image/jpeg"],
    "service-image": [
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/webp",
        "image/avif",
    ],
    "service-item-image": [
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/webp",
        "image/avif",
    ],
    "chat-image": ["image/jpeg", "image/jpg", "image/png", "image/webp"],
    "lost-found-image": ["image/jpeg", "image/jpg", "image/png", "image/webp"],
};
