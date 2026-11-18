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
        default:
            return `${base}/misc/${ownerId ?? "misc"}`;
    }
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
};
