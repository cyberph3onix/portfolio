"use client";

import { useEffect } from "react";
import { SNOW_END } from "@/lib/season";

/** Winter snow. Switches itself off (and stops being downloaded) after SNOW_END. */
export default function Snow() {
  useEffect(() => {
    if (Date.now() >= SNOW_END) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    import("@/lib/snow").then(({ startSnow }) => {
      if (!cancelled) stop = startSnow(SNOW_END);
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  return null;
}
