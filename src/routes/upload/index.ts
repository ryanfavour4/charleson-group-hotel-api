import { Router, Request, Response } from "express";
import multer from "multer";
import { encryptObject } from "#src/utils/crypt";
import { uploadImage } from "#src/controller/upload";
import { getEnv } from "#src/utils/env";
import { isDevEnv } from "#src/utils/isDev";

const router = Router();
const upload = multer({
    dest: isDevEnv() ? "src/dumps" : "dist/dumps",
});

const demoUsers = [
    {
        id: "47bd:1c32:8b17:22d6:d5f4:8166:e531:34ef/73",
        email: "achess3@answers.com",
        timestamp: "7/11/2023",
        ipAddress: "135.233.32.79",
    },
];

router.get("/", (_: Request, res: Response) => {
    res.status(200).json(encryptObject(demoUsers));
});
router.post("/image", upload.single("image"), uploadImage);

export default router;
