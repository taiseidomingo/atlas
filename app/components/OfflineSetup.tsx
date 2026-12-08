"use client";

import { useEffect } from "react";
import { startOfflineMap } from "@/lib/offlineMap";

/** Saves the campus map to the device, whichever page is opened first. */
export default function OfflineSetup() {
  useEffect(startOfflineMap, []);
  return null;
}
