"use client";

import { useEffect, useRef, useState } from "react";
import { createServerClock, measureClockOffset } from "@/lib/sync/clock";

/** Interval pengukuran ulang offset, untuk mengantisipasi jam yang bergeser. */
const REMEASURE_INTERVAL_MS = 10 * 60 * 1000;

/**
 * Menyediakan pembaca waktu server yang sudah dikoreksi offset.
 *
 * Mengembalikan fungsi yang stabil (identitasnya tidak berubah antar render)
 * supaya aman dipakai di dalam interval tanpa memicu pembuatan ulang efek.
 */
export function useServerClock() {
  const clockRef = useRef<() => number>(() => Date.now());
  const [calibrated, setCalibrated] = useState(false);
  const [offsetMs, setOffsetMs] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function calibrate() {
      const estimate = await measureClockOffset();
      if (cancelled) return;
      clockRef.current = createServerClock(estimate);
      setOffsetMs(estimate.offsetMs);
      setCalibrated(true);
    }

    void calibrate();
    const timer = setInterval(() => void calibrate(), REMEASURE_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const serverNowRef = useRef(() => clockRef.current());

  return { serverNow: serverNowRef.current, calibrated, offsetMs };
}
