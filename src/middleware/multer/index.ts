import multer from "multer";

const multerMemory = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 20 * 1024 * 1024 }, // 20MB (change 20 to 200 for 200mb, 1000 will equal 1gb but i don't know what you are doing with 1 gigabyte for goodness sake)
});

export default multerMemory;
