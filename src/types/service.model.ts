import { Document, Types } from "mongoose";
import { IUploadTypes } from "#src/types/upload.model";

/**
 * Service Publication Lifecycle Statuses:
 * - 'draft': Initial staging state; only accessible by administrators in the management panel.
 * - 'active': Publicly visible, active for live customer discovery and booking.
 * - 'inactive': Temporarily archived or disabled; hidden from public discovery. Protects historical records.
 */
export const SERVICE_STATUSES = ["draft", "active", "inactive"] as const;
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

/**
 * Service Booking Modes:
 * Defines how a customer interacts with and books the service.
 *
 * - 'item_selection':
 *   For services where customers choose one or more items from a list embedded inside the Service.
 *   Examples: Restaurant dining (dishes/drinks), Spa treatments (massages, facials).
 *   The backend calculates the total from the selected items, verified prices, and quantities.
 *
 * - 'direct_booking':
 *   For services where customers book a session, appointment, or access slot directly without selecting
 *   multiple priced embedded catalog items.
 *   Examples: Gym fitness sessions, Swimming pool access, Personal training sessions.
 *   Describes the booking interaction style (session-based), not whether the customer pays online or receives the service for free.
 *   A direct booking can still have a fixed price or require an enquiry.
 *
 * - 'fixed_booking':
 *   For reserving a dedicated facility, venue, or space for a defined period or booking arrangement.
 *   Examples: Executive Boardrooms, Conference halls, Grand Banquet Ballrooms, Private facility rentals.
 *   Supports duration-based allocations such as full calendar days or reserved time blocks.
 */
export const SERVICE_BOOKING_MODES = [
    "item_selection",
    "direct_booking",
    "fixed_booking",
] as const;
export type ServiceBookingMode = (typeof SERVICE_BOOKING_MODES)[number];

/**
 * Service Pricing Modes:
 * Defines how the service price is determined and billed.
 *
 * - 'fixed':
 *   The service has an advertised baseline rate. The backend calculates the final amount
 *   using the configured price and price unit (e.g., flat booking fee, rate per day, rate per hour).
 *
 * - 'per_item':
 *   Pricing is determined solely by the sum of customer-selected embedded items (menu dishes, treatments).
 *   The final amount is: sum(selectedItem.unitPrice * quantity).
 *
 * - 'enquiry':
 *   Custom or bespoke services where the customer submits a booking/consultation request without an
 *   immediate upfront charge (initial totalAmount = 0). Hotel staff review requirements and quote later.
 */
export const SERVICE_PRICING_MODES = [
    "fixed",
    "per_item",
    "enquiry",
] as const;
export type ServicePricingMode = (typeof SERVICE_PRICING_MODES)[number];

/**
 * Service Price Units (Applicable when pricingMode is 'fixed'):
 *
 * - 'per_booking':
 *   One fixed fee for the entire reservation, regardless of duration or group size.
 *
 * - 'per_day':
 *   Rate charged per reserved calendar day. The backend computes inclusive billable calendar days:
 *   (endMidnight - startMidnight) / 86400000 + 1.
 *
 * - 'per_hour':
 *   Rate charged per billable hour or validated time duration block.
 *
 * - 'per_person':
 *   Rate is multiplied by the validated number of guests attending the booking.
 */
export const SERVICE_PRICE_UNITS = [
    "per_booking",
    "per_day",
    "per_hour",
    "per_person",
] as const;
export type ServicePriceUnit = (typeof SERVICE_PRICE_UNITS)[number];

export interface IServiceItem {
    _id: Types.ObjectId;
    name: string;
    description?: string;
    image?: Types.ObjectId | IUploadTypes;
    price?: number;
    isActive: boolean;
}

export interface IServiceAmenity {
    label: string;
    icon?: string;
}

export interface IService extends Document {
    _id: Types.ObjectId;
    name: string;
    slug: string;
    description: string;
    category?: string;
    coverImage: Types.ObjectId | IUploadTypes;
    images?: (Types.ObjectId | IUploadTypes)[];
    amenities: string[]; // ["High-Speed Wi-Fi", "Air Conditioning", "Refreshments"]
    items?: IServiceItem[];
    status: ServiceStatus;
    sortOrder?: number;
    bookingMode: ServiceBookingMode;
    pricingMode: ServicePricingMode;
    price?: number;
    priceUnit?: ServicePriceUnit;
    rating: {
        average: number;
        totalReviews: number;
    };
    hotelId?: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}

/**
 * Service Compatibility Validation:
 * Enforces business logic coherence between booking interactions and pricing models.
 *
 * Supported Combinations:
 * 1. 'item_selection' + 'per_item':
 *    Customers pick individual items from an embedded catalog (e.g., Restaurant meals, Spa treatments).
 *    Total amount is dynamically computed from item unit prices and quantities.
 *
 * 2. 'direct_booking' + 'fixed':
 *    Direct appointment or session with a predetermined price (e.g., Gym session at fixed hourly/entry fee).
 *
 * 3. 'direct_booking' + 'enquiry':
 *    Direct appointment or specialized session requiring quotation or custom scheduling (e.g., Private coaching).
 *
 * 4. 'fixed_booking' + 'fixed':
 *    Dedicated facility reservation with known duration rates (e.g., Boardroom rental per calendar day).
 *
 * 5. 'fixed_booking' + 'enquiry':
 *    Large-scale venue or event space reservation requiring custom quotation (e.g., Grand Ballroom gala).
 *
 * Rejected Combinations:
 * - 'item_selection' + 'fixed' is rejected: An item-selection service prices items individually, not at a blanket flat fee.
 * - 'item_selection' + 'enquiry' is rejected: Item selection requires defined catalog pricing.
 * - 'fixed_booking' + 'per_item' is rejected: Facility space rentals do not sell embedded catalog items as the primary booking mechanism.
 * - 'direct_booking' + 'per_item' is rejected: Direct appointment/session bookings do not involve itemized menu selection.
 */
export function isValidBookingPricingCombination(
    bookingMode: ServiceBookingMode,
    pricingMode: ServicePricingMode
): boolean {
    if (bookingMode === "item_selection" && pricingMode === "per_item") return true;
    if (bookingMode === "direct_booking" && (pricingMode === "fixed" || pricingMode === "enquiry")) return true;
    if (bookingMode === "fixed_booking" && (pricingMode === "fixed" || pricingMode === "enquiry")) return true;
    return false;
}
