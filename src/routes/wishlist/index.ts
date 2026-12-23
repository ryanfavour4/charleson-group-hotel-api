import { Router } from "express";
import { requireAuthValidation } from "#src/middleware/auth";
import {
    getMyWishlist,
    addToWishlist,
    removeFromWishlist,
} from "#src/controller/wishlist";

const router = Router();

router.get("/", requireAuthValidation, getMyWishlist);
router.post("/", requireAuthValidation, addToWishlist);
router.post("/:roomTypeId", requireAuthValidation, addToWishlist);
router.delete("/:roomTypeId", requireAuthValidation, removeFromWishlist);

export default router;
