declare namespace NodeJS {
    interface ProcessEnv {
        PORT: string;
        ENCRYPTION_ALGORITHM: string;
        ENCRYPTION_KEY: string;
    }
}
declare global {
    namespace Express {
        interface Request {
            user?: {
                id: string;
                email: string;
                fullName: string;
                userId: string;
            };
        }
    }
}
