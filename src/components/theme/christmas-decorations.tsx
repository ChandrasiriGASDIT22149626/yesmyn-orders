"use client";

import React from "react";

export function ChristmasTreeIllustration({
  className = "h-16 w-16",
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 80 88"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Gold Star */}
      <path
        d="M40 4L42.7 10.6L49.8 11.2L44.4 15.9L46.1 22.8L40 19.1L33.9 22.8L35.6 15.9L30.2 11.2L37.3 10.6L40 4Z"
        fill="#C6A45B"
      />
      {/* Top Tier */}
      <path d="M40 18L56 38H24L40 18Z" fill="#174B3B" stroke="#C6A45B" strokeWidth="1" />
      {/* Middle Tier */}
      <path d="M40 31L62 54H18L40 31Z" fill="#123D32" stroke="#C6A45B" strokeWidth="1" />
      {/* Bottom Tier */}
      <path d="M40 45L68 70H12L40 45Z" fill="#0B2922" stroke="#C6A45B" strokeWidth="1" />
      {/* Trunk */}
      <rect x="35" y="70" width="10" height="12" rx="2" fill="#C6A45B" fillOpacity="0.85" />
      {/* Subtle Ornaments */}
      <circle cx="36" cy="34" r="2.2" fill="#C6A45B" />
      <circle cx="46" cy="46" r="2.4" fill="#B83A42" />
      <circle cx="32" cy="50" r="2.1" fill="#F5F5F0" />
      <circle cx="48" cy="62" r="2.5" fill="#C6A45B" />
      <circle cx="28" cy="63" r="2.2" fill="#B83A42" />
    </svg>
  );
}

export function ChristmasBrandOrnament({
  className = "h-4 w-4",
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M12 2L13.9 6.6L18.8 7L15.1 10.2L16.2 15L12 12.4L7.8 15L8.9 10.2L5.2 7L10.1 6.6L12 2Z"
        fill="#C6A45B"
      />
      <path
        d="M6 19.5C8 17.8 10 17 12 17C14 17 16 17.8 18 19.5"
        stroke="#C6A45B"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ChristmasGoldStar({
  className = "h-3.5 w-3.5",
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M10 1.5L12 7L17.8 7.4L13.4 11.1L14.8 16.8L10 13.7L5.2 16.8L6.6 11.1L2.2 7.4L8 7L10 1.5Z"
        fill="#C6A45B"
      />
    </svg>
  );
}
