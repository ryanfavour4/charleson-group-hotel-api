import "dotenv/config";
import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import bodyParser from "body-parser";
import useragent from "express-useragent";
import rateLimit from "express-rate-limit";
import swaggerDocs from "swagger-ui-express";
import swaggerjson from "./docs/swagger.json";
import passport from "passport";
import { googleStrategy } from "./configs/passport";
import { getEnv } from "./utils/env";
import { isDevEnv } from "./utils/isDev";
import session from "express-session";
import MongoStore from "connect-mongo";
import authRouter from "./routes/auth";
import uploadRouter from "./routes/upload";
import uploadTransparentRouter from "./routes/upload-transparent";
import adminAuthRouter from "./routes/admin";
import usersRouter from "./routes/user";
import roomTypesRouter from "./routes/room-type";
import servicesRouter from "./routes/service";
import servicesBookingsRouter from "./routes/service-booking";
import roomsRouter from "./routes/room";
import bookingsRouter from "./routes/booking";
import paymentRouter from "./routes/payment";
import reviewRouter from "./routes/review";
import chatRouter from "./routes/chat";
import supportRoutes from "./routes/support";
import wishlistRouter from "./routes/wishlist";
import lostFoundRouter from "./routes/lost-found";
import createHttpError, { isHttpError } from "http-errors";

const app = express();
app.set("trust proxy", 1);

const allowedOrigins = [
    "http://localhost:2025", // frontend dev
    "http://127.0.0.1:2025", // sometimes needed
    "http://localhost:2026", // frontend dev
    "http://127.0.0.1:2026", // sometimes needed
    "http://localhost:2000", // backend dev
    "http://127.0.0.1:2000", // sometimes backend
    "https://charleson-hotel-webapp-v2.vercel.app", // dev
    "https://charleson-group-hotel-api.onrender.com", // dev
    "https://charleson-hotel-webapp-v2.vercel.app", // prod
    "https://charleson-hotel-webapp-project.vercel.app", // prod
    "https://charleson-hotel-webapp-ten.vercel.app", // prod
    "https://charleson-hotel-admin.vercel.app", // admin dev
    "https://xrfgs5cc-2025.uks1.devtunnels.ms", // admin dev
    "https://xrfgs5cc-2026.uks1.devtunnels.ms", // admin dev
    "https://www.charlesongroups.com", // prod
    "https://charlesongroups.com", // prod
    "https://charlsonluxuryhotels.com", // prod
    "https://www.charlsonluxuryhotels.com", // prod
    "https://api.charlsonluxuryhotels.com", // prod
    "https://beautiful-luxury-hotel-demo-webapp.vercel.app", // demo
];

export const corsOriginValidator = function (
    origin: string | undefined,
    callback: (err: Error | null, allow?: boolean) => void,
) {
    if (isDevEnv()) return callback(null, true);

    if (!origin) return callback(null, true); // allow mobile / postman

    if (allowedOrigins.includes(origin)) {
        return callback(null, true);
    }

    console.log("❌🔀 CORS BLOCKED:", origin);
    return callback(
        new Error("❌🔀 CORS not allowed from this origin"),
    );
};

// Middleware setup
app.use(
    cors({
        origin: corsOriginValidator,
        credentials: true, // important if you’re using cookies or sessions
    }),
);
app.use(
    session({
        secret: getEnv("JWT_SECRET"),
        resave: false,
        saveUninitialized: true,
        store: MongoStore.create({
            mongoUrl: getEnv("MONGODB_URI"),
            ttl: 60 * 5, // 5 minutes
        }),
        cookie: {
            secure: getEnv("ENVIRONMENT") === "production",
            maxAge: 1000 * 60 * 5,
            sameSite: "lax", // VERY IMPORTANT for OAuth
        },
    }),
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(bodyParser.json());
app.use(useragent.express());
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && "body" in err) {
        return res.status(400).json({ message: "Invalid JSON body" });
    }
    next(err);
});
app.use(
    rateLimit({
        windowMs: 15 * 60 * 1000, // 15 mins
        max: 200, // generous for normal usage
        message: {
            message: "Too many requests. Please try again later.",
        },
    }),
);

passport.use(googleStrategy);
app.use(passport.initialize());

// Routes
app.use("/docs", swaggerDocs.serve, swaggerDocs.setup(swaggerjson));
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/upload", uploadRouter);
app.use("/api/v1/upload-transparent", uploadTransparentRouter);
app.use("/api/v1/admin/auth", adminAuthRouter);
app.use("/api/v1/admin", adminAuthRouter);
app.use("/api/v1/users", usersRouter);
app.use("/api/v1/room-types", roomTypesRouter);
app.use("/api/v1/services", servicesRouter);
app.use("/api/v1/services-bookings", servicesBookingsRouter);
app.use("/api/v1/service-bookings", servicesBookingsRouter);
app.use("/api/v1/rooms", roomsRouter);
app.use("/api/v1/bookings", bookingsRouter);
app.use("/api/v1/booking", bookingsRouter);
app.use("/api/v1/payments", paymentRouter);
app.use("/api/v1/payment", paymentRouter);
app.use("/api/v1/reviews", reviewRouter);
app.use("/api/v1/support", supportRoutes);
app.use("/api/v1/wishlist", wishlistRouter);
app.use("/api/v1/lost-found", lostFoundRouter);
app.use("/api/v1/chat", chatRouter);

app.get("/", (_, res) =>
    res
        .status(200)
        .json(
            `Welcome to Charleson's Group Hotel API. Visit /docs for Swagger documentation. Explore the API endpoints and enjoy your stay!`,
        ),
);

// ! FALLBACK 404 MIDDLEWARE
app.use((req, res, next) => {
    next(createHttpError(404, "Route/Endpoint not found"));
});

// ! ERROR CATCH ALL MIDDLEWARE
// eslint-disable-next-line @typescript-eslint/no-unused-vars
// ! ERROR CATCH ALL MIDDLEWARE
app.use((error: any, req: Request, res: Response, _next: NextFunction) => {
    console.error(`⛓️‍💥 Catch all error (${req.url}): `, error);

    let statusCode = 500;
    let errorMessage = "An unknown error occurred";

    // 1. Handle Mongoose CastError (Invalid ObjectIds)
    if (error.name === "CastError") {
        statusCode = 400;
        errorMessage = `Invalid format for field "${error.path}": [${error.value}]. Expected a valid ObjectId.`;
    }

    // 2. Handle http-errors (like your 404 fallback)
    else if (isHttpError(error)) {
        statusCode = error.status;
        errorMessage = error.message;
    }

    // 3. Handle standard Errors
    else if (error instanceof Error) {
        errorMessage = error.message;
    }

    // Clean, readable response for the frontend
    res.status(statusCode).json({
        error: {
            message: errorMessage,
            type: error.name || "Error",
            // Only show stack/raw details in dev mode
            ...(isDevEnv() && { raw: error, stack: error.stack }),
        },
    });
});

export default app;
