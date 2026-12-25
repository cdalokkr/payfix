"use client";

import React, { useId, useState } from "react";
import { cn } from "@/lib/utils";

interface LogoProps {
  className?: string;
  textClassName?: string;
  showText?: boolean;
  size?: "sm" | "md" | "lg" | "xl";
}

function FlatBrandMark({ className }: { className?: string }) {
  const rawId = useId();
  const safeId = rawId.replace(/:/g, "");
  const pinCutId = `niyamo-pin-cut-${safeId}`;
  const pinRingId = `niyamo-pin-ring-${safeId}`;

  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("shrink-0", className)}
      aria-hidden="true"
    >
      <defs>
        <mask id={pinCutId}>
          <rect width="100" height="100" fill="#fff" />
          <circle cx="67" cy="65.5" r="5.6" fill="#000" />
        </mask>
        <mask id={pinRingId}>
          <rect width="100" height="100" fill="#fff" />
          <path
            d="M67 49.5c-8.7 0-15.8 6.8-15.8 15.2 0 10.3 11.2 21.8 14.2 24.8a2.2 2.2 0 0 0 3.2 0c3-3 14.2-14.5 14.2-24.8 0-8.4-7.1-15.2-15.8-15.2z"
            fill="#000"
          />
        </mask>
      </defs>
      <rect
        x="7"
        y="7"
        width="86"
        height="86"
        rx="22"
        stroke="currentColor"
        strokeWidth="5.8"
      />
      <g
        mask={`url(#${pinRingId})`}
        stroke="currentColor"
        strokeWidth="5.8"
        strokeLinecap="round"
      >
        <line x1="47" y1="22.5" x2="47" y2="30.5" />
        <line x1="21.5" y1="48" x2="29.5" y2="48" />
        <line x1="47" y1="65.5" x2="47" y2="73.5" />
        <path d="M 60.4 26.2 A 25.6 25.6 0 1 0 72.1 42.8" />
      </g>
      <path
        d="M39.5 45.2 L48 53.7 L69.8 31.2"
        stroke="currentColor"
        strokeWidth="6.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M67 53.8c-6.6 0-11.9 5.1-11.9 11.4 0 7.7 8.4 16.4 10.8 18.8a1.5 1.5 0 0 0 2.2 0c2.4-2.4 10.8-11.1 10.8-18.8 0-6.3-5.3-11.4-11.9-11.4z"
        fill="currentColor"
        mask={`url(#${pinCutId})`}
      />
    </svg>
  );
}

/**
 * Global Master Platform / App Brand Logo
 * Exclusively for Public Areas (Login, Register, Landing, etc.)
 * Strictly isolated from any tenant's private logo.
 */
export default function Logo({
  className,
  textClassName,
  showText = true,
  size = "md",
}: LogoProps) {
  const [imgError, setImgError] = useState(false);

  // Respect explicit env override if configured; otherwise render crisp flat 2D vector mark
  const masterAppLogoUrl = process.env.NEXT_PUBLIC_APP_LOGO_URL || null;

  const sizeClasses = {
    sm: { box: "h-8 w-8", text: "text-xl", gap: "gap-2" },
    md: { box: "h-10 w-10", text: "text-2xl", gap: "gap-2.5" },
    lg: { box: "h-12 w-12", text: "text-3xl", gap: "gap-3" },
    xl: { box: "h-14 w-14", text: "text-[34px]", gap: "gap-3.5" },
  }[size];

  return (
    <div
      className={cn(
        "flex items-center select-none text-brand-primary",
        sizeClasses.gap,
        className
      )}
    >
      {masterAppLogoUrl && !imgError ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={masterAppLogoUrl}
          alt="NIYAMO Platform"
          onError={() => setImgError(true)}
          className={cn("shrink-0 object-contain", sizeClasses.box)}
        />
      ) : (
        <FlatBrandMark className={sizeClasses.box} />
      )}

      {showText && (
        <span
          className={cn(
            "font-extrabold leading-none tracking-tight text-brand-primary",
            sizeClasses.text,
            textClassName
          )}
        >
          NIYAMO
        </span>
      )}
    </div>
  );
}
