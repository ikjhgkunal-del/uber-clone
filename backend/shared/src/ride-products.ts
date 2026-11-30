import { ServiceError } from "./errors.js";

export const rideProducts = [
  {
    id: "car",
    name: "Uber Go",
    capacity: 4,
    description: "Affordable, everyday car rides",
    fareBps: 10000,
  },
  {
    id: "auto",
    name: "Auto",
    capacity: 3,
    description: "An easy ride around the city",
    fareBps: 7000,
  },
  {
    id: "bike",
    name: "Bike",
    capacity: 1,
    description: "Affordable two-wheeler rides",
    fareBps: 4200,
  },
  {
    id: "sedan",
    name: "Go Sedan",
    capacity: 4,
    description: "Comfortable rides in a sedan",
    fareBps: 11500,
  },
  {
    id: "xl",
    name: "UberXL",
    capacity: 6,
    description: "Extra room for groups of up to 6",
    fareBps: 16500,
  },
] as const;
export type RideType = (typeof rideProducts)[number]["id"];
export const rideTypes = rideProducts.map((p) => p.id);
export function rideProduct(type: string = "car") {
  const product = rideProducts.find((p) => p.id === type);
  if (!product)
    throw new ServiceError("Choose a supported ride category.", 400);
  return product;
}
export function publicProducts() {
  return rideProducts.map(({ fareBps, ...product }) => product);
}
export function validateVehicleSeats(type: string, seats: number) {
  rideProduct(type);
  if (
    !Number.isInteger(seats) ||
    seats < 1 ||
    seats > 8 ||
    (type === "bike" && seats !== 1) ||
    (type === "auto" && seats > 3) ||
    (type === "xl" && seats < 6)
  )
    throw new ServiceError(
      "Bike requires 1 passenger seat, Auto allows up to 3, and UberXL requires at least 6.",
      400,
    );
}
