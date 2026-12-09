import { Suspense } from "react";
import { PolicyView } from "./PolicyView";

export default function PolicyPage() {
  return (
    <Suspense fallback={<div className="glass mx-auto h-80 max-w-4xl animate-pulse rounded-[28px]" />}>
      <PolicyView />
    </Suspense>
  );
}
