import Hotel from "#src/models/hotel";
import { IHotel } from "#src/types/hotel.model";

export async function getOrCreateDefaultHotel(): Promise<IHotel> {
    let hotel = await Hotel.findOne();

    if (!hotel) {
        hotel = await Hotel.create({
            name: "Charleson Luxury Hotel",
            description:
                "Charleson Luxury Hotel in Port Harcourt is a top-rated boutique hotel featuring free WiFi, Eunice restaurant, Mmadukaego bar, and an infinity pool with rooftop views. Guests enjoy spacious suites with private gardens, 24-hour three-tiered security, and free parking. Every room is equipped with air conditioning, smart lighting, and marble walk-in bathrooms designed for total comfort.",
            address:
                "3-7 Charleson Drive, Igwuruta-Ali Off Airport Road, 511101",
            city: "Port Harcourt City",
            state: "Port Harcourt",
            slug: "charleson-luxury-hotel",
            country: "Nigeria",
        });
    }

    return hotel;
}
