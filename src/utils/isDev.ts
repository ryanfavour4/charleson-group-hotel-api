import { getEnv } from "./env";

export const isDevEnv = () => getEnv("ENVIRONMENT") === "development";
