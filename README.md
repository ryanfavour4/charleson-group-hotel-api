# Charleson Group Hotel API - Project Documentation

## Project Overview

**Charleson Group Hotel API** is a comprehensive backend API for a hotel management and booking system built with **TypeScript**, **Express.js**, and **Node.js**. This is a RESTful API that handles hotel operations, user management, authentication, room management, and real-time notifications.

**Project Status:** 🚧 In Development - Phase 1 Complete

- ✅ Core infrastructure established
- ✅ User authentication & authorization
- ✅ Hotel and room management
- ✅ File upload management
- ✅ Real-time notifications via WebSockets
- ✅ Email verification & password reset
- ✅ KYC (Know Your Customer) verification
- ⏳ Coming Soon: Booking system, Payment integration, Chat/Messaging system

---

## Technology Stack

### Backend Framework & Language

- **TypeScript 5.8** - Type-safe JavaScript
- **Node.js 18** - JavaScript runtime
- **Express.js 5.1** - Web framework
- **Socket.IO 4.8** - Real-time communication

### Database & ODM

- **MongoDB** - NoSQL document database
- **Mongoose 8.16** - MongoDB object modeling
- **Connect-Mongo 5.1** - MongoDB session store

### Authentication & Security

- **Passport.js 0.7** - Authentication middleware
- **Passport Google OAuth 2.0** - Google authentication strategy
- **JWT (jsonwebtoken 9.0)** - JSON Web Tokens for secure auth
- **bcryptjs 3.0** - Password hashing
- **Crypto** - Encryption utilities

### File Management

- **Multer 2.0** - File upload handling
- **Cloudinary 2.8** - Cloud file storage & image processing

### Email & Communication

- **Nodemailer 7.0** - Email sending
- **Resend 6.2** - Email API service

### Utilities & Tools

- **Nanoid 3** - Unique ID generation
- **Date-fns 4.1** - Date manipulation
- **Node-Cron 4.2** - Scheduled jobs
- **Node-Fetch 3.3** - HTTP requests
- **Express Session 1.18** - Session management
- **Form-Data 4.0** - Multipart form handling
- **HTTP-Errors 2.0** - HTTP error handling
- **Express User-Agent 1.0** - User agent detection

### Development Tools

- **ts-node-dev** - TypeScript development server with hot reload
- **tsc-alias 1.8** - TypeScript path alias resolution
- **TSConfig-Paths 4.2** - Path mapping support
- **ESLint 9.31** - Code linting
- **Module-Alias 2.2** - Node module aliasing

### Deployment

- **Render.yaml** - Deployment configuration for Render.com

---

## Project Structure

charleson-group-hotel-api/
├── src/
│ ├── app.ts # Express app configuration
│ ├── index.ts # Server entry point & Socket.IO setup
│ ├── socket.ts # WebSocket event handlers initialization
│ │
│ ├── configs/ # Configuration files
│ │ ├── cloudinary.ts # Cloudinary setup
│ │ ├── mongodb.ts # MongoDB connection
│ │ └── passport.ts # Passport authentication strategies
│ │
│ ├── controller/ # Route handlers & business logic
│ │ ├── admin/ # Admin management endpoints
│ │ ├── auth/ # Authentication endpoints
│ │ ├── hotel/ # Hotel management endpoints
│ │ ├── room-type/ # Room type management endpoints
│ │ ├── upload/ # File upload endpoints
│ │ ├── upload-transparency/ # Background removal endpoints
│ │ └── user/ # User profile management endpoints
│ │
│ ├── middleware/ # Express middleware
│ │ ├── auth/ # Authentication validation middleware
│ │ └── multer/ # File upload middleware configuration
│ │
│ ├── models/ # Mongoose schemas
│ │ ├── admin/ # Admin schema
│ │ ├── hotel/ # Hotel schema
│ │ ├── room-type/ # Room type schema
│ │ ├── upload/ # File upload metadata schema
│ │ └── user/ # User schema
│ │
│ ├── routes/ # API route definitions
│ │ ├── admin/ # Admin routes
│ │ ├── auth/ # Auth routes (email/password, Google OAuth)
│ │ ├── hotel/ # Hotel routes (currently disabled)
│ │ ├── room-type/ # Room type routes
│ │ ├── upload/ # Upload routes
│ │ ├── upload-transparent/ # Transparent background routes
│ │ └── user/ # User routes
│ │
│ ├── sockets/ # WebSocket handlers
│ │ └── notification/ # Real-time notification system
│ │
│ ├── types/ # TypeScript type definitions
│ │ ├── admin.model.ts
│ │ ├── custom.d.ts
│ │ ├── express-useragent.d.ts
│ │ ├── hotel.model.ts
│ │ ├── room-type.model.ts
│ │ ├── session.d.ts
│ │ ├── socket.d.ts
│ │ ├── upload.model.ts
│ │ └── user.model.ts
│ │
│ ├── templates/ # Email templates
│ │ ├── forgot-password-email.html
│ │ └── verify-email.html
│ │
│ ├── utils/ # Helper functions
│ │ ├── calculate-discount.ts # Discount calculation logic
│ │ ├── cron-jobs.ts # Scheduled tasks
│ │ ├── crypt.ts # Encryption/decryption utilities
│ │ ├── env.ts # Environment variable management
│ │ ├── get-ip-address.ts # IP address extraction
│ │ ├── isDev.ts # Development environment check
│ │ ├── jwt.ts # JWT utilities
│ │ ├── mails.ts # Email utilities
│ │ ├── nanoid.ts # Unique ID generation
│ │ ├── resolve-upload-folder.ts # Upload path resolution
│ │ └── send-mail.ts # Email sending wrapper
│ │
│ ├── docs/
│ │ └── swagger.json # API documentation
│ │
│ └── dumps/ # Database dumps (local development)
│
├── scripts/
│ └── post-build.js # Post-build script
│
├── package.json # Project dependencies
├── tsconfig.json # TypeScript configuration
├── eslint.config.mjs # ESLint configuration
├── render.yaml # Deployment configuration
└── client_secret_*.json # Google OAuth credentials

---

## Core Features Implemented

### 1. **User Authentication & Authorization**

- Email/password signup and login
- Google OAuth 2.0 integration
- JWT-based session management
- Email verification with token expiration
- Password reset & forgot password flow
- Change password functionality
- User profile management (edit profile)
- KYC (Know Your Customer) verification process

**Endpoints:** `/auth/signup`, `/auth/login`, `/auth/verify-email`, `/auth/forgot-password`, `/auth/reset-password`, etc.

### 2. **User Management**

- User profile creation and updates
- Avatar upload with Cloudinary
- Referral tracking system
- User activity logging (IP address, user agent)
- Account status management

**Endpoints:** `/user/profile`, `/user/referrals`, etc.

### 3. **Hotel Management**

- Create, read, update, delete hotel information
- Hotel images management
- Hotel ratings and reviews tracking
- Hotel metadata (address, contact info, tags)
- Hotel status management (active/inactive)

**Database Model:** Hotel with relationships to images, ratings, and metadata

### 4. **Room Type Management**

- Room type configuration with detailed attributes
- Multi-image and video support
- Amenities listing
- Pricing with discount support
- Room availability tracking
- Room ratings and likes
- Featured room highlighting
- Automatic slug generation

**Room Attributes:**

- Name, description, bed type, room size
- Base price with discount percentage
- Unit count (available units)
- Max guests capacity
- Video tours support
- Tags for categorization

**Endpoints:** `/room-type/create`, `/room-type/list`, `/room-type/update`, etc.

### 5. **File Upload Management**

- Multi-file upload support
- Cloudinary cloud storage integration
- File metadata storage in MongoDB
- Background removal (transparency) service
- Upload progress tracking
- File deletion capability
- Image optimization through Cloudinary

**Supported Features:**

- Direct file upload to Cloudinary
- Transparent background removal on demand
- File organization by upload ID

**Endpoints:** `/upload`, `/upload/remove-bg`, etc.

### 6. **Real-Time Notifications via WebSockets**

- Socket.IO integration for live updates
- Notification broadcasting
- Room-based messaging
- Real-time event handling

**Socket Events:**

- `sendNotification` - Send notifications to specific users
- `notifyEveryOne` - Broadcast notifications to all connected users
- `joinRoom` - Join a notification room
- `sendMessage` - Send real-time messages

### 7. **Admin Management**

- Admin user creation and management
- Admin authentication
- Admin-specific operations
- Admin dashboard endpoints

### 8. **Session & Cookie Management**

- Express session configuration
- MongoDB session persistence
- Secure cookie handling
- CORS configuration with allowed origins
- 5-minute session timeout

### 9. **Email System**

- Email verification on signup
- Password reset emails
- HTML email templates
- Resend + Nodemailer integration
- Email template rendering

### 10. **Scheduled Jobs**

- Cleanup of unverified users (cron job)
- Automated user verification expiration
- Scheduled task management via Node-Cron

### 11. **API Documentation**

- Swagger/OpenAPI documentation
- Accessible at `/api-docs` endpoint
- Comprehensive endpoint documentation

---

## API Architecture

### CORS Configuration

The API supports requests from:

- `http://localhost:2025` - Frontend dev
- `http://localhost:2026` - Frontend dev (alternative)
- `https://charleson-hotel-webapp-v2.vercel.app` - Production
- Mobile clients and Postman (requests without origin)

### Authentication Strategy

- **JWT Tokens** for stateless authentication
- **Sessions** for OAuth flows
- **Middleware validation** for protected routes
- Role-based access control (User, Admin)

### Error Handling

- Custom HTTP error handling
- Invalid JSON body detection
- Global error middleware
- Proper HTTP status codes
- Detailed error messages

---

## Environment Variables Required (ENV)

## Server

PORT=3000
NODE_ENV=production|development
ENVIRONMENT=production|development

## Database

MONGODB_URI=mongodb+srv://...

## Authentication

JWT_SECRET=your_secret_key
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret

## File Storage

CLOUDINARY_API_KEY=your_cloudinary_key
CLOUDINARY_API_SECRET=your_cloudinary_secret
CLOUDINARY_CLOUD_NAME=your_cloud_name

## Email

RESEND_API_KEY=your_resend_key
NODEMAILER_USER=your_email
NODEMAILER_PASSWORD=your_password

## URLs

APP_BASE_URL=<http://localhost:3000>
CALLBACK_URL=<http://localhost:3000/auth/google/callback>

## Scripts

## Development

yarn dev              # Start dev server with hot reload

## Build & Production

yarn build            # Compile TypeScript and prepare distribution
yarn build:windows    # Windows-specific build
yarn start            # Run production build

## Code Quality

yarn lint             # Run ESLint on TypeScript files

## Compilation

yarn compile          # Compile TypeScript only

Future Development Roadmap

## 🔜 Phase 2: Booking System

Booking creation and management
Check-in/check-out date handling
Booking status tracking (pending, confirmed, cancelled)
Reservation calendar
Booking history for users
Booking confirmation emails

## 🔜 Phase 3: Payment Integration

Stripe/PayPal integration
Payment processing
Invoice generation
Payment history
Refund management
Multiple payment methods

## 🔜 Phase 4: Chat/Messaging System

Real-time user-to-user messaging
Message persistence in database
Chat room management
Message notifications
Typing indicators
Read receipts
Chat history

## 🔜 Phase 5: Advanced Features

Review and rating system
Wishlist/favorites
Search and filtering
Advanced hotel management
Analytics dashboard
User activity tracking

## Code Quality & Standards

**Language:** TypeScript with strict type checking
Linting: ESLint configured
**Module Resolution:** Path aliases (#src/*) for cleaner imports
Testing: Ready for integration/e2e tests
**Error Handling:** Comprehensive error management with proper HTTP codes
**Security:** JWT, password hashing, CORS, session management
Key Integration Points

## External Services

Google OAuth - User authentication
Cloudinary - Image storage and processing
MongoDB - Data persistence
Resend/Nodemailer - Email delivery
Render.com - Hosting and deployment
Internal Architecture
MVC Pattern - Models, Controllers, Routes
Middleware-based - Centralized auth and validation
Socket.IO - Real-time communication layer
Modular Structure - Organized by feature/resource

## Notes for Development

**Module Aliases:** Use #src/path instead of relative paths for cleaner imports

**TypeScript Paths:** Configured in tsconfig.json with #src mapping

**Environment-specific:** Development and production configurations differ (CORS, cookies)

**Session Management:** MongoDB session store for distributed deployments

**Error Boundaries:** Uncaught exceptions and unhandled rejections are logged and exit process

## Contributors & Deployment

Repository: charleson-group-hotel-api
Deployed on: Render.com
Current Status: Active development

---

Last Updated: December 11, 2025
Version: 1.0.0 (Phase 1 Complete)
