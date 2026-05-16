import { getEnv } from "./env";

export const GOOGLE_FORMS_FEEDBACK_URL =
    getEnv("GOOGLE_FORMS_FEEDBACK_URL") ||
    "https://forms.gle/P6bkDeH2yZPc2i6t9";
