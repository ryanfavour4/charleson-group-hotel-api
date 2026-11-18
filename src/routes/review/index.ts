import { Router } from "express";
import { createReview, getReviews, deleteReview } from "#src/controller/review";
import { requireAnyAuthRoleValidation } from "../../middleware/auth"; // Adjust import to your exact middleware

const router = Router();

// GET reviews doesn't need auth (public can see reviews)
router.get("/", getReviews);
router.get("/all", getReviews);

// POST and DELETE require the user to be logged in
router.post("/create", requireAnyAuthRoleValidation, createReview);
router.delete("/:id", requireAnyAuthRoleValidation, deleteReview);

export default router;
