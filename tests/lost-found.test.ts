import "dotenv/config";
import dns from "dns";
try {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
} catch {
    // ignore DNS override errors
}

import http from "http";
import mongoose from "mongoose";
import axios from "axios";
import app from "../src/app";
import Admin from "../src/models/admin";
import LostFoundClaim from "../src/models/lost-found-claims";
import LostFoundItem from "../src/models/lost-found-items";
import Upload from "../src/models/upload";
import User from "../src/models/user";
import { getEnv } from "../src/utils/env";
import { generateAdminToken, generateToken } from "../src/utils/jwt";
import genId from "../src/utils/nanoid";

interface TestResult {
    num: number;
    title: string;
    passed: boolean;
    details: string;
}

const results: TestResult[] = [];
function record(num: number, title: string, passed: boolean, details: string) {
    results.push({ num, title, passed, details });
    console.log(`${passed ? "✅ PASS" : "❌ FAIL"} [Test ${num}] ${title}: ${details}`);
}

async function runTests() {
    console.log("\n=======================================================");
    console.log("CHARLESTON API — LOST & FOUND TEST SUITE");
    console.log("=======================================================\n");

    await mongoose.connect(getEnv("MONGODB_URI"));

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;

    const suffix = Date.now();
    let userA: any = null;
    let userB: any = null;
    let staffAdmin: any = null;
    let fullAdmin: any = null;
    const createdItemIds: string[] = [];
    const createdUploadIds: string[] = [];

    try {
        userA = await User.create({
            email: `lf-user-a-${suffix}@example.com`,
            userId: `LFA-${genId(6)}`,
            fullName: "LostFound Guest A",
            emailVerified: true,
        });
        userB = await User.create({
            email: `lf-user-b-${suffix}@example.com`,
            userId: `LFB-${genId(6)}`,
            fullName: "LostFound Guest B",
            emailVerified: true,
        });
        staffAdmin = await Admin.create({
            email: `lf-staff-${suffix}@example.com`,
            userId: `LF-STAFF-${genId(6)}`,
            fullName: "LostFound Staff",
            password: "Password123!",
            role: "staff",
            status: "active",
        });
        fullAdmin = await Admin.create({
            email: `lf-admin-${suffix}@example.com`,
            userId: `LF-ADMIN-${genId(6)}`,
            fullName: "LostFound Admin",
            password: "Password123!",
            role: "admin",
            status: "active",
        });

        const tokenA = generateToken({ id: userA._id, email: userA.email });
        const tokenB = generateToken({ id: userB._id, email: userB.email });
        const staffToken = generateAdminToken({
            id: staffAdmin._id,
            email: staffAdmin.email,
            role: "staff",
        });
        const adminToken = generateAdminToken({
            id: fullAdmin._id,
            email: fullAdmin.email,
            role: "admin",
        });

        const client = axios.create({
            baseURL: baseUrl,
            validateStatus: () => true,
        });

        // 1. Unauthenticated access rejected
        const unauthGuest = await client.get("/lost-found");
        const unauthAdmin = await client.get("/lost-found/admin/items");
        record(
            1,
            "Unauthenticated guest & admin requests return 401",
            unauthGuest.status === 401 && unauthAdmin.status === 401,
            `guest=${unauthGuest.status}, admin=${unauthAdmin.status}`,
        );

        // 2. Guest report creation forces status="lost"
        const reportRes = await client.post(
            "/lost-found",
            {
                title: "Black Leather Wallet",
                description: "Lost near the main lobby reception desk",
                location: "Main Lobby",
                status: "found", // attempt to spoof found status
                internalNotes: "Attempted spoof",
            },
            { headers: { Authorization: `Bearer ${tokenA}` } },
        );
        const lostReportId = reportRes.data?.item?._id;
        if (lostReportId) createdItemIds.push(lostReportId);
        record(
            2,
            "Guest POST /lost-found creates lost report and ignores spoofed status",
            reportRes.status === 201 &&
                reportRes.data?.item?.status === "lost" &&
                reportRes.data?.item?.internalNotes === undefined,
            `status=${reportRes.status}, itemStatus=${reportRes.data?.item?.status}`,
        );

        // 3. Guest ownership isolation
        const guestBList = await client.get("/lost-found", {
            headers: { Authorization: `Bearer ${tokenB}` },
        });
        const guestBSeeA = (guestBList.data?.myReports || []).some(
            (i: any) => String(i._id) === String(lostReportId),
        );
        const guestBDetail = await client.get(`/lost-found/${lostReportId}`, {
            headers: { Authorization: `Bearer ${tokenB}` },
        });
        record(
            3,
            "Guest B cannot view Guest A's private lost report",
            guestBList.status === 200 &&
                !guestBSeeA &&
                guestBDetail.status === 403,
            `listHasA=${guestBSeeA}, detailStatus=${guestBDetail.status}`,
        );

        // 4. Staff records a found item with private internalNotes & deleted image test
        const tempUpload = await Upload.create({
            url: "https://example.com/temp-lf.jpg",
            publicId: `lost-found-test-${suffix}`,
            assetId: `asset-${suffix}`,
            type: "lost-found-image",
            resourceType: "image",
            ownerId: staffAdmin._id,
            ownerModel: "Admin",
        });
        createdUploadIds.push(String(tempUpload._id));

        const foundRes = await client.post(
            "/lost-found/admin/items",
            {
                title: "Silver Wristwatch",
                description: "Analog watch with brown leather strap",
                location: "Infinity Pool Area",
                internalNotes: "Engraved initials J.K. on back",
                imageId: String(tempUpload._id),
            },
            { headers: { Authorization: `Bearer ${staffToken}` } },
        );
        const foundItemId = foundRes.data?.item?._id;
        if (foundItemId) createdItemIds.push(foundItemId);

        const guestASeeFound = await client.get("/lost-found", {
            headers: { Authorization: `Bearer ${tokenA}` },
        });
        const foundEntry = (guestASeeFound.data?.foundItems || []).find(
            (i: any) => String(i._id) === String(foundItemId),
        );
        record(
            4,
            "Staff records found item; guest sees item without internalNotes",
            foundRes.status === 201 &&
                foundRes.data?.item?.status === "found" &&
                Boolean(foundEntry) &&
                foundEntry.internalNotes === undefined,
            `status=${foundRes.status}, visible=${Boolean(foundEntry)}, hasNotes=${foundEntry?.internalNotes !== undefined}`,
        );

        // 5. Guest A submits a claim -> item transitions to claimed
        const claimARes = await client.post(
            `/lost-found/${foundItemId}/claim`,
            {
                explanation: "It has my initials J.K. engraved on the case back",
                supportingDetails: "Purchased in 2024",
            },
            { headers: { Authorization: `Bearer ${tokenA}` } },
        );
        const claimAId = claimARes.data?.claim?._id;
        const itemAfterClaimA = await LostFoundItem.findById(foundItemId).lean();
        record(
            5,
            "Guest A submits claim and item transitions to claimed",
            claimARes.status === 201 &&
                claimARes.data?.claim?.status === "pending" &&
                itemAfterClaimA?.status === "claimed",
            `status=${claimARes.status}, itemStatus=${itemAfterClaimA?.status}`,
        );

        // 6. Duplicate active claim prevented
        const dupClaimRes = await client.post(
            `/lost-found/${foundItemId}/claim`,
            {
                explanation: "Trying to submit a duplicate claim",
            },
            { headers: { Authorization: `Bearer ${tokenA}` } },
        );
        record(
            6,
            "Duplicate active claim by same guest returns 409",
            dupClaimRes.status === 409,
            `status=${dupClaimRes.status}`,
        );

        // 7. Competing claim by Guest B allowed while pending
        const claimBRes = await client.post(
            `/lost-found/${foundItemId}/claim`,
            {
                explanation: "I lost a silver watch near the pool yesterday",
            },
            { headers: { Authorization: `Bearer ${tokenB}` } },
        );
        const claimBId = claimBRes.data?.claim?._id;
        record(
            7,
            "Competing claim by Guest B is allowed while item is unverified",
            claimBRes.status === 201 && claimBRes.data?.claim?.status === "pending",
            `status=${claimBRes.status}`,
        );

        // 8. Staff role cannot approve claims or close cases
        const staffApproveRes = await client.patch(
            `/lost-found/admin/claims/${claimAId}`,
            { decision: "approved" },
            { headers: { Authorization: `Bearer ${staffToken}` } },
        );
        const staffCloseRes = await client.patch(
            `/lost-found/admin/items/${foundItemId}`,
            { status: "closed" },
            { headers: { Authorization: `Bearer ${staffToken}` } },
        );
        record(
            8,
            "Staff receives 403 when trying to approve claim or close case",
            staffApproveRes.status === 403 && staffCloseRes.status === 403,
            `approve=${staffApproveRes.status}, close=${staffCloseRes.status}`,
        );

        // 9. Admin approves Guest A's claim -> auto-rejects Guest B's claim
        const approveRes = await client.patch(
            `/lost-found/admin/claims/${claimAId}`,
            { decision: "approved", decisionNote: "Engraving verified" },
            { headers: { Authorization: `Bearer ${adminToken}` } },
        );
        const claimBAfter = await LostFoundClaim.findById(claimBId).lean();
        const itemAfterApprove = await LostFoundItem.findById(foundItemId).lean();
        const myClaimsB = await client.get("/lost-found/my-claims", {
            headers: { Authorization: `Bearer ${tokenB}` },
        });
        record(
            9,
            "Admin approval sets item approved and auto-rejects competing claims",
            approveRes.status === 200 &&
                itemAfterApprove?.status === "approved" &&
                String(itemAfterApprove?.approvedClaimId) === String(claimAId) &&
                claimBAfter?.status === "rejected" &&
                myClaimsB.data?.claims?.[0]?.status === "rejected",
            `status=${approveRes.status}, itemStatus=${itemAfterApprove?.status}, claimB=${claimBAfter?.status}`,
        );

        // 10. Cannot claim an approved item
        const lateClaimRes = await client.post(
            `/lost-found/${foundItemId}/claim`,
            { explanation: "Late claim on already approved item" },
            { headers: { Authorization: `Bearer ${tokenB}` } },
        );
        record(
            10,
            "Submitting claim on approved item returns 400",
            lateClaimRes.status === 400,
            `status=${lateClaimRes.status}`,
        );

        // 11. Invalid status transitions & Admin closure
        const invalidApproveStatus = await client.patch(
            `/lost-found/admin/items/${lostReportId}`,
            { status: "approved" },
            { headers: { Authorization: `Bearer ${adminToken}` } },
        );
        const closeRes = await client.patch(
            `/lost-found/admin/items/${foundItemId}`,
            { status: "closed", closureReason: "Handed over to guest at reception" },
            { headers: { Authorization: `Bearer ${adminToken}` } },
        );
        const modifyClosedRes = await client.patch(
            `/lost-found/admin/items/${foundItemId}`,
            { title: "Modified Closed Title" },
            { headers: { Authorization: `Bearer ${adminToken}` } },
        );
        record(
            11,
            "Invalid transitions rejected and Admin can close approved item",
            invalidApproveStatus.status === 400 &&
                closeRes.status === 200 &&
                closeRes.data?.item?.status === "closed" &&
                modifyClosedRes.status === 400,
            `invalidApprove=${invalidApproveStatus.status}, close=${closeRes.status}, modifyClosed=${modifyClosedRes.status}`,
        );

        // 12. Standalone claim rejection reverts item from claimed -> found
        const found2Res = await client.post(
            "/lost-found/admin/items",
            {
                title: "Blue Umbrella",
                description: "Compact umbrella found in restaurant",
                location: "Charleson Restaurant",
            },
            { headers: { Authorization: `Bearer ${staffToken}` } },
        );
        const found2Id = found2Res.data?.item?._id;
        if (found2Id) createdItemIds.push(found2Id);

        const claim2Res = await client.post(
            `/lost-found/${found2Id}/claim`,
            { explanation: "Blue umbrella with wooden handle" },
            { headers: { Authorization: `Bearer ${tokenA}` } },
        );
        const reject2Res = await client.patch(
            `/lost-found/admin/claims/${claim2Res.data?.claim?._id}`,
            { decision: "rejected", decisionNote: "Handle material does not match" },
            { headers: { Authorization: `Bearer ${adminToken}` } },
        );
        const item2AfterReject = await LostFoundItem.findById(found2Id).lean();
        record(
            12,
            "Rejecting sole pending claim reverts item from claimed to found",
            reject2Res.status === 200 &&
                reject2Res.data?.claim?.status === "rejected" &&
                item2AfterReject?.status === "found",
            `status=${reject2Res.status}, itemStatus=${item2AfterReject?.status}`,
        );

        // 13. Claim with evidenceImageId returns evidenceImage.url in admin claims & handles deleted Upload
        const evidenceUpload = await Upload.create({
            url: "https://example.com/claim-evidence-lf.jpg",
            publicId: `lost-found-evidence-${suffix}`,
            assetId: `ev-asset-${suffix}`,
            type: "lost-found-image",
            resourceType: "image",
            ownerId: userB._id,
            ownerModel: "User",
        });
        createdUploadIds.push(String(evidenceUpload._id));

        const claimWithEvidenceRes = await client.post(
            `/lost-found/${found2Id}/claim`,
            {
                explanation: "Blue umbrella with brass tip and receipt attached",
                evidenceImageId: String(evidenceUpload._id),
            },
            { headers: { Authorization: `Bearer ${tokenB}` } },
        );
        const adminClaimsWithEv = await client.get(
            `/lost-found/admin/claims?itemId=${found2Id}`,
            { headers: { Authorization: `Bearer ${adminToken}` } },
        );
        const matchedClaim = (adminClaimsWithEv.data?.claims || []).find(
            (c: any) => String(c._id) === String(claimWithEvidenceRes.data?.claim?._id),
        );

        await Upload.findByIdAndDelete(tempUpload._id);
        await Upload.findByIdAndDelete(evidenceUpload._id);

        const afterDeleteImgRes = await client.get(
            `/lost-found/admin/items/${foundItemId}`,
            { headers: { Authorization: `Bearer ${staffToken}` } },
        );
        const afterDeleteEvClaims = await client.get(
            `/lost-found/admin/claims?itemId=${found2Id}`,
            { headers: { Authorization: `Bearer ${adminToken}` } },
        );
        const matchedAfterDel = (afterDeleteEvClaims.data?.claims || []).find(
            (c: any) => String(c._id) === String(claimWithEvidenceRes.data?.claim?._id),
        );

        record(
            13,
            "Claim evidenceImage returns url in admin queue and null when Upload deleted",
            claimWithEvidenceRes.status === 201 &&
                matchedClaim?.evidenceImage?.url ===
                    "https://example.com/claim-evidence-lf.jpg" &&
                afterDeleteImgRes.status === 200 &&
                afterDeleteImgRes.data?.item?.image === null &&
                matchedAfterDel?.evidenceImage === null,
            `evUrl=${matchedClaim?.evidenceImage?.url}, itemImgAfterDel=${afterDeleteImgRes.data?.item?.image}, evAfterDel=${matchedAfterDel?.evidenceImage}`,
        );
    } finally {
        if (createdItemIds.length) {
            await LostFoundClaim.deleteMany({ itemId: { $in: createdItemIds } });
            await LostFoundItem.deleteMany({ _id: { $in: createdItemIds } });
        }
        if (createdUploadIds.length) {
            await Upload.deleteMany({ _id: { $in: createdUploadIds } });
        }
        if (userA?._id) await User.findByIdAndDelete(userA._id);
        if (userB?._id) await User.findByIdAndDelete(userB._id);
        if (staffAdmin?._id) await Admin.findByIdAndDelete(staffAdmin._id);
        if (fullAdmin?._id) await Admin.findByIdAndDelete(fullAdmin._id);
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await mongoose.disconnect();
    }

    const passedCount = results.filter((r) => r.passed).length;
    console.log(`\nSummary: ${passedCount}/${results.length} passed`);
    if (passedCount !== results.length) {
        process.exit(1);
    }
    process.exit(0);
}

runTests().catch((err) => {
    console.error("Test suite error:", err);
    process.exit(1);
});
