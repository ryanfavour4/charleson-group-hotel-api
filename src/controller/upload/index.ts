// import { Request, RequestHandler, Response } from "express";
// import fs from "fs";
// import path from "path";
// import removeBg from "#src/helpers/remove-bg";

// export const uploadImage: RequestHandler = async (
//     req: Request,
//     res: Response
// ) => {
//     try {
//         if (!req.file) {
//             return res.status(400).json({ error: "No file uploaded" });
//         }

//         // 1) Call remove.bg
//         const outputBuffer = await removeBg(req.file.path);

//         // 2) Save as PNG locally
//         const outputPath = path.join(
//             "src",
//             "uploads",
//             `${Date.now()}-nobg.png`
//         );
//         fs.writeFileSync(outputPath, outputBuffer);

//         // 3) (Optional) Save to MongoDB here if you want
//         // const savedImage = await Image.create({
//         //   originalName: req.file.originalname,
//         //   mimeType: "image/png",
//         //   data: outputBuffer,
//         // });

//         // 4) Clean up temp uploaded file
//         fs.unlinkSync(req.file.path);

//         res.status(201).json({
//             message: "Image processed successfully",
//             filePath: outputPath,
//             // imageId: savedImage?._id,
//         });
//     } catch (err) {
//         console.error(err);
//         res.status(500).json({ error: "Failed to process image" });
//     }
// };

import { Request, Response, RequestHandler } from "express";
import fs from "fs";
import path from "path";
import removeBg from "#src/helpers/remove-bg";
import { getEnv } from "#src/utils/env";

export const uploadImage: RequestHandler = async (
    req: Request,
    res: Response
) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: "No file uploaded" });
        }

        // 1️⃣ Ensure upload folder exists (runtime, outside src)
        const uploadDir = path.resolve(
            process.cwd(),
            `${
                getEnv("ENVIRONMENT") === "development"
                    ? "src/uploads"
                    : "dist/uploads"
            }`
        );
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }

        // 2️⃣ Process image
        const outputBuffer = await removeBg(req.file.path);

        // 3️⃣ Save processed image
        const outputPath = path.join(uploadDir, `${Date.now()}-nobg.png`);
        await fs.promises.writeFile(outputPath, outputBuffer);

        // 4️⃣ Clean up temp file
        await fs.promises.unlink(req.file.path);

        res.status(201).json({
            message: "Image processed successfully",
            filePath: outputPath,
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to process image" });
    }
};
