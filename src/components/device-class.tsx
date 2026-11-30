"use client";

import { useEffect } from "react";

type Nav = { deviceMemory?: number; hardwareConcurrency?: number; connection?: { saveData?: boolean } };

/** Little memory, few cores, or data saver on. Unknown values count as capable. */
export const isWeakDevice = (nav: Nav) =>
  (nav.deviceMemory ?? 8) <= 2 || (nav.hardwareConcurrency ?? 8) <= 4 || nav.connection?.saveData === true;

/**
 * Marks weak devices with html.lite, which swaps frosted blur for solid
 * colour (see globals.css): little memory, few cores, or data saver on.
 */
export function DeviceClass() {
  useEffect(() => {
    document.documentElement.classList.toggle("lite", isWeakDevice(navigator as Navigator & Nav));
  }, []);
  return null;
}
