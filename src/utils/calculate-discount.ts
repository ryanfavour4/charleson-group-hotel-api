export function calculateDiscount(basePrice: number, discountPercent?: number) {
    if (!discountPercent || discountPercent <= 0) return basePrice;

    const discountValue = (discountPercent / 100) * basePrice;
    return Math.ceil(basePrice - discountValue); // round up so hotel doesn't lose
}
