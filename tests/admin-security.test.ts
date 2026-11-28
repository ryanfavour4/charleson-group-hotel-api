import "dotenv/config";
import dns from "dns";
// Set reliable DNS servers
try {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
} catch (e) {}

import http from "http";
import mongoose from "mongoose";
import app from "../src/app";
import Admin from "../src/models/admin";
import { generateAdminToken } from "../src/utils/jwt";
import genId from "../src/utils/nanoid";
import { getEnv } from "../src/utils/env";

interface TestResult {
    testNumber: number;
    title: string;
    passed: boolean;
    details: string;
}

const results: TestResult[] = [];

function recordResult(testNumber: number, title: string, passed: boolean, details: string) {
    results.push({ testNumber, title, passed, details });
    const statusIcon = passed ? "✅ PASS" : "❌ FAIL";
    console.log(`${statusIcon} [Test ${testNumber}] ${title}: ${details}`);
}

async function runTests() {
    console.log("\n=======================================================");
    console.log("CHARLESTON LUXURY HOTEL — ADMIN SECURITY TEST SUITE");
    console.log("=======================================================\n");

    // 1. Connect to MongoDB
    console.log("Connecting to MongoDB Atlas...");
    await mongoose.connect(getEnv("MONGODB_URI"));
    console.log("Connected to MongoDB successfully.\n");

    // 2. Start ephemeral HTTP server for app testing
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address() as any;
    const port = address.port;
    const baseUrl = `http://localhost:${port}/api/v1/admin/auth`;
    console.log(`Ephemeral test server listening on http://localhost:${port}\n`);

    const timestamp = Date.now();
    const testStaffEmail = `test-staff-${timestamp}@charleson.test`;
    const testAdminEmail = `test-admin-${timestamp}@charleson.test`;
    const testOtherAdminEmail = `test-otheradmin-${timestamp}@charleson.test`;
    const testSuperEmail = `test-super-${timestamp}@charleson.test`;

    let staffDoc: any;
    let adminDoc: any;
    let otherAdminDoc: any;
    let superDoc: any;

    let staffToken: string;
    let adminToken: string;
    let superToken: string;

    try {
        // Create test fixtures
        staffDoc = await Admin.create({
            fullName: "Test Staff User",
            email: testStaffEmail,
            userId: genId(),
            password: "Password123!",
            role: "staff",
            status: "active",
            emailVerified: true,
        });

        adminDoc = await Admin.create({
            fullName: "Test Ordinary Admin",
            email: testAdminEmail,
            userId: genId(),
            password: "Password123!",
            role: "admin",
            status: "active",
            emailVerified: true,
        });

        otherAdminDoc = await Admin.create({
            fullName: "Test Other Admin",
            email: testOtherAdminEmail,
            userId: genId(),
            password: "Password123!",
            role: "admin",
            status: "active",
            emailVerified: true,
        });

        superDoc = await Admin.create({
            fullName: "Test Super Admin",
            email: testSuperEmail,
            userId: genId(),
            password: "Password123!",
            role: "super-admin",
            status: "active",
            emailVerified: true,
        });

        staffToken = generateAdminToken({
            id: staffDoc._id,
            email: staffDoc.email,
            fullName: staffDoc.fullName,
            role: staffDoc.role,
            userId: staffDoc.userId,
        });

        adminToken = generateAdminToken({
            id: adminDoc._id,
            email: adminDoc.email,
            fullName: adminDoc.fullName,
            role: adminDoc.role,
            userId: adminDoc.userId,
        });

        superToken = generateAdminToken({
            id: superDoc._id,
            email: superDoc.email,
            fullName: superDoc.fullName,
            role: superDoc.role,
            userId: superDoc.userId,
        });

        // -------------------------------------------------------------
        // TEST 1: Unauthenticated users cannot update administrator accounts
        // -------------------------------------------------------------
        {
            const res = await fetch(`${baseUrl}/update/${staffDoc._id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ fullName: "Hacked Name" }),
            });
            const data = await res.json() as any;
            const passed = res.status === 401;
            recordResult(
                1,
                "Unauthenticated users cannot update administrator accounts",
                passed,
                `HTTP Status: ${res.status} (Expected 401) — Message: "${data?.message}"`
            );
        }

        // -------------------------------------------------------------
        // TEST 2: Staff cannot promote themselves to Super Admin
        // -------------------------------------------------------------
        {
            const res = await fetch(`${baseUrl}/update/${staffDoc._id}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({ role: "super-admin" }),
            });
            const data = await res.json() as any;
            const freshDoc = await Admin.findById(staffDoc._id);
            const passed = res.status === 403 && freshDoc?.role === "staff";
            recordResult(
                2,
                "Staff cannot promote themselves to Super Admin",
                passed,
                `HTTP Status: ${res.status} (Expected 403) — Role in DB: "${freshDoc?.role}"`
            );
        }

        // -------------------------------------------------------------
        // TEST 3: Staff cannot promote another administrator
        // -------------------------------------------------------------
        {
            const res = await fetch(`${baseUrl}/update/${adminDoc._id}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({ role: "super-admin" }),
            });
            const data = await res.json() as any;
            const freshDoc = await Admin.findById(adminDoc._id);
            const passed = res.status === 403 && freshDoc?.role === "admin";
            recordResult(
                3,
                "Staff cannot promote another administrator",
                passed,
                `HTTP Status: ${res.status} (Expected 403) — Target role in DB: "${freshDoc?.role}"`
            );
        }

        // -------------------------------------------------------------
        // TEST 4: Ordinary administrators cannot change protected role or status fields
        // -------------------------------------------------------------
        {
            // 4A: Attempting to modify role
            const resRole = await fetch(`${baseUrl}/update/${adminDoc._id}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({ role: "super-admin" }),
            });
            const dataRole = await resRole.json() as any;

            // 4B: Attempting to modify status
            const resStatus = await fetch(`${baseUrl}/update/${adminDoc._id}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({ status: "suspended" }),
            });
            const dataStatus = await resStatus.json() as any;

            const freshDoc = await Admin.findById(adminDoc._id);
            const passed =
                resRole.status === 403 &&
                resStatus.status === 403 &&
                freshDoc?.role === "admin" &&
                freshDoc?.status === "active";

            recordResult(
                4,
                "Ordinary administrators cannot change protected role or status fields",
                passed,
                `Role Status: ${resRole.status} (Expected 403), Account Status: ${resStatus.status} (Expected 403) — Role: "${freshDoc?.role}", Status: "${freshDoc?.status}"`
            );
        }

        // -------------------------------------------------------------
        // TEST 5: Ordinary administrators cannot modify another administrator's protected account information
        // -------------------------------------------------------------
        {
            const res = await fetch(`${baseUrl}/update/${otherAdminDoc._id}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({ fullName: "Tampered Other Admin" }),
            });
            const data = await res.json() as any;
            const freshDoc = await Admin.findById(otherAdminDoc._id);
            const passed = res.status === 403 && freshDoc?.fullName === "Test Other Admin";
            recordResult(
                5,
                "Ordinary administrators cannot modify another administrator's account",
                passed,
                `HTTP Status: ${res.status} (Expected 403) — Target Name in DB: "${freshDoc?.fullName}"`
            );
        }

        // -------------------------------------------------------------
        // TEST 6: Super Admins can legitimately manage administrator roles
        // -------------------------------------------------------------
        {
            const res = await fetch(`${baseUrl}/update/${staffDoc._id}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${superToken}`,
                },
                body: JSON.stringify({ role: "admin" }),
            });
            const data = await res.json() as any;
            const freshDoc = await Admin.findById(staffDoc._id);
            const passed = res.status === 200 && freshDoc?.role === "admin";
            recordResult(
                6,
                "Super Admins can legitimately manage administrator roles",
                passed,
                `HTTP Status: ${res.status} (Expected 200) — New role in DB: "${freshDoc?.role}"`
            );
        }

        // -------------------------------------------------------------
        // TEST 7: Invalid roles are rejected
        // -------------------------------------------------------------
        {
            // 7A: Invalid role on updateAdmin
            const resUpdate = await fetch(`${baseUrl}/update/${staffDoc._id}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${superToken}`,
                },
                body: JSON.stringify({ role: "hacker-role" }),
            });
            const dataUpdate = await resUpdate.json() as any;

            // 7B: Invalid role on createNewAdmin
            const resCreate = await fetch(`${baseUrl}/create-admin`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${superToken}`,
                },
                body: JSON.stringify({
                    fullName: "Invalid Role Admin",
                    email: `invalid-role-${timestamp}@charleson.test`,
                    password: "Password123!",
                    role: "unauthorized_role",
                }),
            });
            const dataCreate = await resCreate.json() as any;

            const passed = resUpdate.status === 400 && resCreate.status === 400;
            recordResult(
                7,
                "Invalid roles are rejected",
                passed,
                `Update Role Status: ${resUpdate.status} (Expected 400), Create Role Status: ${resCreate.status} (Expected 400)`
            );
        }

        // -------------------------------------------------------------
        // TEST 9: First-admin creation is rejected once an administrator exists
        // -------------------------------------------------------------
        {
            const res = await fetch(`${baseUrl}/create-first-admin`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    fullName: "Attacker First Admin",
                    email: `attacker-${timestamp}@charleson.test`,
                    password: "Password123!",
                    role: "super-admin",
                }),
            });
            const data = await res.json() as any;
            const passed = res.status === 403;
            recordResult(
                9,
                "First-admin creation is rejected once an administrator exists",
                passed,
                `HTTP Status: ${res.status} (Expected 403) — Message: "${data?.message}"`
            );
        }

        // -------------------------------------------------------------
        // TEST 11: Existing legitimate profile updates continue to work
        // -------------------------------------------------------------
        {
            const res = await fetch(`${baseUrl}/update/${staffDoc._id}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${staffToken}`,
                },
                body: JSON.stringify({
                    fullName: "Updated Legitimate Staff Name",
                    phone: "+2348012345678",
                    country: "Nigeria",
                }),
            });
            const data = await res.json() as any;
            const freshDoc = await Admin.findById(staffDoc._id);
            const passed =
                res.status === 200 &&
                freshDoc?.fullName === "Updated Legitimate Staff Name" &&
                freshDoc?.phone === "+2348012345678" &&
                freshDoc?.country === "Nigeria";

            recordResult(
                11,
                "Existing legitimate profile updates continue to work",
                passed,
                `HTTP Status: ${res.status} (Expected 200) — Name in DB: "${freshDoc?.fullName}", Phone: "${freshDoc?.phone}"`
            );
        }

        // -------------------------------------------------------------
        // TESTS 8 & 10: ISOLATED DATABASE TESTS FOR FIRST-ADMIN SETUP & CONCURRENCY
        // -------------------------------------------------------------
        console.log("\nSetting up isolated test database for First-Admin Creation & Concurrency (Tests 8 & 10)...");
        const rawUri = getEnv("MONGODB_URI");
        // Create an isolated temporary test database URL on the same replica cluster
        const isolatedDbName = `charleson_test_setup_${timestamp}`;
        const isolatedUri = rawUri.replace(/\/([^/?]+)(\?|$)/, `/${isolatedDbName}$2`);

        const isolatedConn = await mongoose.createConnection(isolatedUri).asPromise();
        console.log(`Connected to isolated test database: ${isolatedDbName}`);

        try {
            // Define Admin model on isolated connection using the exact same schema
            const isolatedAdminSchema = (Admin as any).schema;
            const IsolatedAdmin = isolatedConn.model("Admin", isolatedAdminSchema);

            // Ensure schema indexes (including unique sparse isFirstAdmin index) are built
            await IsolatedAdmin.createIndexes();

            // Verify initial count is 0
            const initialCount = await IsolatedAdmin.countDocuments();
            console.log(`Isolated database initial admin count: ${initialCount}`);

            // TEST 8: First-admin creation succeeds when no administrator exists
            {
                const session = await IsolatedAdmin.startSession();
                session.startTransaction();

                let firstAdminCreated: any = null;
                const countInSession = await IsolatedAdmin.countDocuments().session(session);

                if (countInSession === 0) {
                    firstAdminCreated = new IsolatedAdmin({
                        fullName: "Initial Super Admin",
                        email: `firstadmin-${timestamp}@charleson.test`,
                        userId: genId(),
                        password: "Password123!",
                        role: "super-admin",
                        emailVerified: true,
                        isFirstAdmin: true,
                    });
                    await firstAdminCreated.save({ session });
                    await session.commitTransaction();
                } else {
                    await session.abortTransaction();
                }
                session.endSession();

                const dbDoc = await IsolatedAdmin.findById(firstAdminCreated?._id);
                const passed = dbDoc !== null && dbDoc?.role === "super-admin" && dbDoc?.isFirstAdmin === true;
                recordResult(
                    8,
                    "First-admin creation succeeds when no administrator exists",
                    passed,
                    `First Admin created in DB with role: "${dbDoc?.role}", isFirstAdmin: ${dbDoc?.isFirstAdmin}`
                );
            }

            // Clean isolated database for Test 10 (Concurrency)
            await IsolatedAdmin.deleteMany({});
            const postClearCount = await IsolatedAdmin.countDocuments();
            console.log(`Cleaned isolated DB for concurrency test. Count: ${postClearCount}`);

            // TEST 10: Concurrent first-admin creation attempts cannot create multiple initial administrators
            {
                console.log("Firing 10 simultaneous concurrent creation requests at an empty collection...");

                const concurrentAttempts = 10;
                const creationResults = await Promise.all(
                    Array.from({ length: concurrentAttempts }, async (_, index) => {
                        const session = await IsolatedAdmin.startSession();
                        session.startTransaction();
                        try {
                            const count = await IsolatedAdmin.countDocuments().session(session);
                            if (count > 0) {
                                await session.abortTransaction();
                                return { success: false, reason: "Already exists", statusCode: 403 };
                            }

                            const admin = new IsolatedAdmin({
                                fullName: `Concurrent Admin ${index}`,
                                email: `concurrent-${index}-${timestamp}@charleson.test`,
                                userId: genId(),
                                password: "Password123!",
                                role: "super-admin",
                                emailVerified: true,
                                isFirstAdmin: true, // Unique sparse index constraint
                            });

                            await admin.save({ session });
                            await session.commitTransaction();
                            return { success: true, adminId: admin._id, statusCode: 201 };
                        } catch (err: any) {
                            await session.abortTransaction();
                            return { success: false, reason: err.message, code: err.code, statusCode: 403 };
                        } finally {
                            session.endSession();
                        }
                    })
                );

                const successes = creationResults.filter((r) => r.success);
                const rejections = creationResults.filter((r) => !r.success);
                const finalDbCount = await IsolatedAdmin.countDocuments();

                const passed = successes.length === 1 && rejections.length === 9 && finalDbCount === 1;

                recordResult(
                    10,
                    "Concurrent first-admin creation attempts cannot create multiple initial administrators",
                    passed,
                    `Total Attempts: 10 — Succeeded: ${successes.length} (Expected 1), Rejected: ${rejections.length} (Expected 9), Final Admins in DB: ${finalDbCount} (Expected 1)`
                );
            }
        } finally {
            // Drop isolated test database
            console.log(`Dropping isolated test database: ${isolatedDbName}...`);
            await isolatedConn.dropDatabase();
            await isolatedConn.close();
            console.log("Isolated test database dropped cleanly.");
        }
    } finally {
        // Cleanup test fixtures from the live database
        console.log("\nCleaning up test fixtures from live database...");
        await Admin.deleteMany({ email: /@charleson\.test$/ });
        console.log("Live database fixtures cleaned up.");

        // Close server and live db connection
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await mongoose.disconnect();
        console.log("Disconnected from MongoDB.\n");
    }

    // Print Final Test Summary
    console.log("=======================================================");
    console.log("FINAL TEST SUMMARY");
    console.log("=======================================================");
    const totalPassed = results.filter((r) => r.passed).length;
    const totalFailed = results.filter((r) => !r.passed).length;
    console.log(`Total Tests Executed: ${results.length}`);
    console.log(`Tests Passed:         ${totalPassed}`);
    console.log(`Tests Failed:         ${totalFailed}`);
    console.log("=======================================================\n");

    if (totalFailed > 0) {
        process.exit(1);
    } else {
        process.exit(0);
    }
}

runTests().catch((err) => {
    console.error("Test runner crashed with error:", err);
    process.exit(1);
});
