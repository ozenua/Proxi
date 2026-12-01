import type { Metadata } from "next";
import { MeasurementsStep } from "./MeasurementsStep";

export const metadata: Metadata = { title: "New order · Measurements" };

export default function Page() {
  return <MeasurementsStep />;
}
