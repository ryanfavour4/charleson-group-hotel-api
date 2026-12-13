import { Model, Types } from "mongoose";
import { SafeMailResult } from "./send-mail";

export type NotificationStateStatus = "sending" | "sent" | "failed" | "skipped";

export interface NotificationStateEntry {
    status?: NotificationStateStatus;
    claimedAt?: Date;
    sentAt?: Date;
    messageId?: string;
    lastError?: string;
}

const DEFAULT_STALE_CLAIM_MS = 5 * 60 * 1000;

export interface IdempotentNotificationParams<T> {
    model: Model<T>;
    documentId: Types.ObjectId | string;
    key: string;
    staleMs?: number;
    legacySentField?: string;
    extraClaimFilter?: Record<string, any>;
    send: () => Promise<SafeMailResult>;
}

export interface IdempotentNotificationOutcome {
    outcome: "sent" | "failed" | "skipped_claimed_or_sent" | "skipped_no_recipient";
    messageId?: string;
    error?: string;
}

/**
 * Concurrency-safe notification claim + confirmation helper backed by MongoDB atomic updates.
 * - Prevents duplicate sends across concurrent webhook / redirect / cron workers.
 * - Distinguishes an attempted claim ('sending') from provider acceptance ('sent').
 * - Reclaims stale 'sending' locks after `staleMs` if a previous process crashed mid-flight.
 * - Leaves 'failed' attempts retryable without marking them as sent.
 */
export async function runIdempotentNotification<T>({
    model,
    documentId,
    key,
    staleMs = DEFAULT_STALE_CLAIM_MS,
    legacySentField,
    extraClaimFilter,
    send,
}: IdempotentNotificationParams<T>): Promise<IdempotentNotificationOutcome> {
    const statusPath = `notifications.${key}.status`;
    const claimedAtPath = `notifications.${key}.claimedAt`;
    const sentAtPath = `notifications.${key}.sentAt`;
    const messageIdPath = `notifications.${key}.messageId`;
    const lastErrorPath = `notifications.${key}.lastError`;

    const staleBefore = new Date(Date.now() - staleMs);

    const claimFilter: Record<string, any> = {
        _id: documentId,
        ...(extraClaimFilter || {}),
        $or: [
            { [statusPath]: { $exists: false } },
            { [statusPath]: null },
            { [statusPath]: "failed" },
            { [statusPath]: "sending", [claimedAtPath]: { $lt: staleBefore } },
        ],
    };

    if (legacySentField) {
        claimFilter[legacySentField] = { $ne: true };
    }

    const claimed = await model
        .findOneAndUpdate(
            claimFilter as any,
            {
                $set: {
                    [statusPath]: "sending",
                    [claimedAtPath]: new Date(),
                },
            } as any,
            { new: true },
        )
        .setOptions({ includeDeleted: true });

    if (!claimed) {
        return { outcome: "skipped_claimed_or_sent" };
    }

    let result: SafeMailResult;
    try {
        result = await send();
    } catch (err: any) {
        result = {
            ok: false,
            error: err?.message || "Unexpected notification error",
        };
    }

    if (result.skipped) {
        await model
            .updateOne(
                { _id: documentId } as any,
                {
                    $set: {
                        [statusPath]: "skipped",
                        [lastErrorPath]: result.error || "No valid recipient",
                    },
                } as any,
            )
            .setOptions({ includeDeleted: true });
        return { outcome: "skipped_no_recipient", error: result.error };
    }

    if (result.ok) {
        const setFields: Record<string, any> = {
            [statusPath]: "sent",
            [sentAtPath]: new Date(),
        };
        if (result.messageId) {
            setFields[messageIdPath] = result.messageId;
        }
        if (legacySentField) {
            setFields[legacySentField] = true;
        }

        await model
            .updateOne(
                { _id: documentId } as any,
                {
                    $set: setFields,
                    $unset: { [lastErrorPath]: 1 },
                } as any,
            )
            .setOptions({ includeDeleted: true });

        return { outcome: "sent", messageId: result.messageId };
    }

    await model
        .updateOne(
            { _id: documentId } as any,
            {
                $set: {
                    [statusPath]: "failed",
                    [lastErrorPath]: result.error || "Email delivery failed",
                },
            } as any,
        )
        .setOptions({ includeDeleted: true });

    return { outcome: "failed", error: result.error };
}
