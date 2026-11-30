"use client";

import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/**
 * The race's one button.
 *
 * The engine came from a project with a full shadcn button; here it only ever
 * needs the big capsule the HUD starts a race with, so this keeps that shape
 * and drops the variants it never used. `variant`/`size` stay in the signature
 * because the HUD still passes them.
 */
export function Button({
  variant: _variant,
  size,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; size?: string }) {
  return (
    <button
      {...props}
      className={cn(
        "btn-race font-extrabold text-white disabled:cursor-not-allowed disabled:opacity-50",
        size === "lg" ? "h-12 px-7 text-base" : "h-10 px-5 text-sm",
        className
      )}
    />
  );
}
