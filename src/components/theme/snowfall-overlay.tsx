"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { useChristmasTheme } from "@/components/theme/christmas-provider";

interface FlakeSpec {
  left: string;
  size: number;
  duration: number;
  delay: number;
  opacity: number;
  drift: number;
  mobileHide?: boolean;
}

// Deterministic lightweight snowflake configuration (no runtime re-renders or JS loops)
const SNOWFLAKES: FlakeSpec[] = [
  { left: "3%", size: 4, duration: 13, delay: -4, opacity: 0.55, drift: 18 },
  { left: "7%", size: 6, duration: 17, delay: -11, opacity: 0.45, drift: -22, mobileHide: true },
  { left: "11%", size: 3, duration: 11, delay: -2, opacity: 0.7, drift: 14 },
  { left: "15%", size: 5, duration: 15, delay: -8, opacity: 0.5, drift: -16, mobileHide: true },
  { left: "19%", size: 7, duration: 20, delay: -15, opacity: 0.35, drift: 24 },
  { left: "23%", size: 4, duration: 12, delay: -6, opacity: 0.65, drift: -12, mobileHide: true },
  { left: "27%", size: 5, duration: 16, delay: -1, opacity: 0.55, drift: 20 },
  { left: "31%", size: 3, duration: 10, delay: -7, opacity: 0.75, drift: -18, mobileHide: true },
  { left: "35%", size: 6, duration: 18, delay: -13, opacity: 0.4, drift: 16 },
  { left: "39%", size: 4, duration: 14, delay: -5, opacity: 0.6, drift: -24, mobileHide: true },
  { left: "43%", size: 5, duration: 15, delay: -9, opacity: 0.5, drift: 14 },
  { left: "47%", size: 7, duration: 21, delay: -17, opacity: 0.35, drift: -15, mobileHide: true },
  { left: "51%", size: 4, duration: 12, delay: -3, opacity: 0.7, drift: 22 },
  { left: "55%", size: 6, duration: 17, delay: -12, opacity: 0.45, drift: -20, mobileHide: true },
  { left: "59%", size: 3, duration: 11, delay: -8, opacity: 0.8, drift: 12 },
  { left: "63%", size: 5, duration: 16, delay: -14, opacity: 0.5, drift: -18, mobileHide: true },
  { left: "67%", size: 4, duration: 13, delay: -6, opacity: 0.6, drift: 24 },
  { left: "71%", size: 7, duration: 19, delay: -10, opacity: 0.38, drift: -14, mobileHide: true },
  { left: "75%", size: 4, duration: 12, delay: -2, opacity: 0.68, drift: 16 },
  { left: "79%", size: 5, duration: 15, delay: -11, opacity: 0.52, drift: -22, mobileHide: true },
  { left: "83%", size: 3, duration: 10, delay: -5, opacity: 0.75, drift: 18 },
  { left: "87%", size: 6, duration: 18, delay: -16, opacity: 0.42, drift: -16, mobileHide: true },
  { left: "91%", size: 4, duration: 14, delay: -7, opacity: 0.62, drift: 20 },
  { left: "95%", size: 5, duration: 16, delay: -12, opacity: 0.48, drift: -14, mobileHide: true },
  { left: "13%", size: 4, duration: 14, delay: -9, opacity: 0.55, drift: 15, mobileHide: true },
  { left: "29%", size: 6, duration: 19, delay: -4, opacity: 0.4, drift: -20 },
  { left: "49%", size: 3, duration: 11, delay: -15, opacity: 0.72, drift: 14, mobileHide: true },
  { left: "69%", size: 5, duration: 15, delay: -3, opacity: 0.5, drift: -17 },
  { left: "85%", size: 6, duration: 20, delay: -9, opacity: 0.36, drift: 19, mobileHide: true },
  { left: "97%", size: 3, duration: 12, delay: -6, opacity: 0.65, drift: -12 },
];

export function SnowfallOverlay() {
  const pathname = usePathname();
  const { mounted, isSnowfallActive } = useChristmasTheme();

  if (!mounted || !isSnowfallActive || pathname?.startsWith("/print/")) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className="yesmyn-snowfall pointer-events-none fixed inset-0 z-40 overflow-hidden print:hidden"
    >
      {SNOWFLAKES.map((flake, index) => (
        <span
          key={index}
          className={`yesmyn-snowflake ${flake.mobileHide ? "hidden sm:block" : "block"}`}
          style={
            {
              left: flake.left,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              opacity: flake.opacity,
              animationDuration: `${flake.duration}s`,
              animationDelay: `${flake.delay}s`,
              "--snow-drift": `${flake.drift}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
