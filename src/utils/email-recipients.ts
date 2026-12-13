export interface EmailRecipient {
    email: string;
    name: string;
}

const HTML_ESCAPE_MAP: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
};

/**
 * Escapes dynamic user/database strings before inserting into HTML email templates.
 */
export function escapeHtml(value: unknown): string {
    if (value === null || value === undefined) return "";
    return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] || ch);
}

export function normalizeEmail(email?: string | null): string | null {
    if (typeof email !== "string") return null;
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !trimmed.includes("@") || /\s/.test(trimmed)) {
        return null;
    }
    return trimmed;
}

function buildGuestName(guest?: {
    firstName?: string | null;
    lastName?: string | null;
}): string {
    if (!guest) return "";
    return [guest.firstName, guest.lastName]
        .map((part) => (typeof part === "string" ? part.trim() : ""))
        .filter(Boolean)
        .join(" ");
}

function extractPopulatedUser(
    userRef: any,
): { email: string | null; name: string } {
    if (!userRef || typeof userRef !== "object") {
        return { email: null, name: "" };
    }
    const email = normalizeEmail(userRef.email);
    const name =
        typeof userRef.fullName === "string" ? userRef.fullName.trim() : "";
    return { email, name };
}

export interface RoomBookingRecipients {
    actualGuest: EmailRecipient | null;
    accountHolder: EmailRecipient | null;
    /** Actual guest email if present, otherwise account holder email */
    forGuest: EmailRecipient | null;
    /** Account holder / payer email if present, otherwise actual guest email */
    forPayer: EmailRecipient | null;
    /** Deduplicated list of actual guest and account holder */
    forCancellation: EmailRecipient[];
}

/**
 * Resolves recipients for room booking notifications.
 * Definitive rule:
 * - For account-based bookings (`userId` present with email), the account holder
 *   is automatically the primary reservation guest as well as the payer/account holder.
 *   `guests[]` represents additional guests.
 * - For manual/admin bookings without `userId`, `guests[0]` remains the primary guest
 *   and fallback payer.
 */
export function resolveRoomBookingRecipients(
    booking: any,
): RoomBookingRecipients {
    const primaryGuestEntry = Array.isArray(booking?.guests)
        ? booking.guests[0]
        : undefined;
    const guestEntryEmail = normalizeEmail(primaryGuestEntry?.email);
    const guestEntryName = buildGuestName(primaryGuestEntry);

    const user = extractPopulatedUser(booking?.userId);

    const accountHolder: EmailRecipient | null = user.email
        ? {
              email: user.email,
              name: user.name || guestEntryName || "Valued Guest",
          }
        : null;

    const fallbackGuest: EmailRecipient | null = guestEntryEmail
        ? {
              email: guestEntryEmail,
              name: guestEntryName || "Valued Guest",
          }
        : null;

    // Account holder is primary guest by default for account-based bookings;
    // manual bookings without userId fall back to guests[0].
    const actualGuest: EmailRecipient | null = accountHolder
        ? accountHolder
        : fallbackGuest;

    const forGuest: EmailRecipient | null = actualGuest;
    const forPayer: EmailRecipient | null = accountHolder
        ? accountHolder
        : fallbackGuest;

    const forCancellation: EmailRecipient[] = [];
    if (forGuest) {
        forCancellation.push(forGuest);
    }

    return {
        actualGuest,
        accountHolder,
        forGuest,
        forPayer,
        forCancellation,
    };
}

export interface ServiceBookingRecipients {
    primary: EmailRecipient | null;
    forCancellation: EmailRecipient[];
}

/**
 * Resolves recipients for service bookings using customerName/customerEmail first,
 * falling back to the associated user account where appropriate.
 */
export function resolveServiceBookingRecipients(
    serviceBooking: any,
): ServiceBookingRecipients {
    const customerEmail = normalizeEmail(serviceBooking?.customerEmail);
    const customerName =
        typeof serviceBooking?.customerName === "string"
            ? serviceBooking.customerName.trim()
            : "";

    const user = extractPopulatedUser(serviceBooking?.user);

    const primary: EmailRecipient | null = customerEmail
        ? {
              email: customerEmail,
              name: customerName || user.name || "Valued Guest",
          }
        : user.email
          ? {
                email: user.email,
                name: customerName || user.name || "Valued Guest",
            }
          : null;

    const forCancellation: EmailRecipient[] = [];
    const seen = new Set<string>();
    if (primary) {
        seen.add(primary.email);
        forCancellation.push(primary);
    }
    if (user.email && !seen.has(user.email)) {
        seen.add(user.email);
        forCancellation.push({
            email: user.email,
            name: user.name || customerName || "Valued Guest",
        });
    }

    return { primary, forCancellation };
}
