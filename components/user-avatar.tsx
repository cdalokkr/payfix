import React, { useState, useEffect } from "react"
import Image from "next/image"
import { cn } from "@/lib/utils"

interface UserAvatarProps {
    src?: string | null
    alt?: string
    initials: string
    className?: string
}

function isOptimizableAvatarSrc(src: string): boolean {
    if (src.startsWith("/")) return true
    try {
        const url = new URL(src)
        return (
            url.protocol === "https:" &&
            (url.hostname.endsWith(".supabase.co") ||
                url.hostname.endsWith(".hf.space") ||
                url.hostname === "images.unsplash.com")
        )
    } catch {
        return false
    }
}

export function UserAvatar({ src, alt, initials, className }: UserAvatarProps) {
    const [hasError, setHasError] = useState(false)

    // Reset error state if image source changes
    useEffect(() => {
        setHasError(false)
    }, [src])

    if (!src || hasError) {
        return (
            <div
                className={cn(
                    "flex size-full items-center justify-center rounded-full bg-primary/10 text-primary font-semibold select-none",
                    className
                )}
            >
                {initials}
            </div>
        )
    }

    return (
        <div className={cn("relative aspect-square size-full rounded-full overflow-hidden shrink-0", className)}>
            <Image
                src={src}
                alt={alt || "User avatar"}
                fill
                sizes="64px"
                unoptimized={!isOptimizableAvatarSrc(src)}
                onError={() => {
                    console.warn(`[UserAvatar] Failed to load image: ${src}. Falling back to initials.`)
                    setHasError(true)
                }}
                className="object-cover object-[center_20%] rounded-full"
                loading="eager"
            />
        </div>
    )
}
