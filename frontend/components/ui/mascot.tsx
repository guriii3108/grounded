"use client";

import Image from "next/image";
import { motion, useReducedMotion } from "framer-motion";
import { useState } from "react";
import { cn } from "../../lib/utils";

export type MascotName = "mochi" | "nova" | "wisp" | "retriever" | "owl" | "mole";
export type MascotPose =
  | "idle"
  | "thinking"
  | "fetching"
  | "celebrate"
  | "error"
  | "judge"
  | "document"
  | "confused"
  | "wave"
  | "sleep"
  | "magnifier"
  | "happy"
  | "scale"
  | "badge";

interface MascotProps {
  name: MascotName;
  pose?: MascotPose;
  size?: number;
  className?: string;
  priority?: boolean;
  delay?: number;
}

type CanonicalName = "mochi" | "nova" | "wisp";

const nameAlias: Record<MascotName, CanonicalName> = {
  mochi: "mochi",
  nova: "nova",
  wisp: "wisp",
  retriever: "mochi",
  owl: "nova",
  mole: "wisp",
};

const availableAssets: Record<CanonicalName, Partial<Record<MascotPose, string>>> = {
  mochi: {
    idle: "/mascot/mochi-idle.webp",
    document: "/mascot/mochi-document.webp",
    fetching: "/mascot/mochi-document.webp",
    confused: "/mascot/mochi-confused.webp",
    error: "/mascot/mochi-confused.webp",
    wave: "/mascot/mochi-wave.webp",
    celebrate: "/mascot/mochi-wave.webp",
    sleep: "/mascot/mochi-sleep.webp",
    thinking: "/mascot/mochi-document.webp",
  },
  nova: {
    idle: "/mascot/nova-idle.webp",
    judge: "/mascot/nova-scale.webp",
    scale: "/mascot/nova-scale.webp",
    badge: "/mascot/nova-badge.webp",
    celebrate: "/mascot/nova-celebrate.webp",
    thinking: "/mascot/nova-thinking.webp",
  },
  wisp: {
    idle: "/mascot/wisp-idle.webp",
    fetching: "/mascot/wisp-magnifier.webp",
    magnifier: "/mascot/wisp-magnifier.webp",
    thinking: "/mascot/wisp-thinking.webp",
    error: "/mascot/wisp-error.webp",
    happy: "/mascot/wisp-happy.webp",
    celebrate: "/mascot/wisp-happy.webp",
  },
};

export function Mascot({
  name,
  pose = "idle",
  size = 56,
  className,
  priority = false,
  delay = 0,
}: MascotProps) {
  const reduceMotion = useReducedMotion();
  const canonical = nameAlias[name] ?? "mochi";
  const resolved = availableAssets[canonical][pose] ?? availableAssets[canonical].idle ?? "/mascot/mochi-idle.webp";
  const fallback = `/mascot/${canonical}-idle.webp`;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = failedSrc === resolved ? fallback : resolved;
  const [lean, setLean] = useState({ x: 0, y: 0, rotate: 0 });
  const [pressed, setPressed] = useState(false);

  const motionPose: "idle" | "thinking" | "fetching" | "judge" | "celebrate" | "error" =
    pose === "celebrate" || pose === "wave" || pose === "happy" || pose === "badge"
      ? "celebrate"
      : pose === "error" || pose === "confused"
      ? "error"
      : pose === "thinking" || pose === "sleep"
      ? "thinking"
      : pose === "judge" || pose === "scale"
      ? "judge"
      : pose === "fetching" || pose === "magnifier" || pose === "document"
      ? "fetching"
      : "idle";

  const stateMotion = {
    idle: { y: [-4, 4, -4] },
    thinking: { y: [-3, 3, -3], rotate: [-2.5, 2.5, -2.5] },
    fetching: { y: [-4, 4, -4], rotate: [-1, 1, -1] },
    judge: { y: [-3, 3, -3], rotate: [-1.5, 1.5, -1.5] },
    celebrate: { y: [0, -10, 0, -6, 0], scale: [1, 1.05, 0.99, 1.03, 1] },
    error: { x: [0, -3, 3, -2, 2, 0], scale: [1, 0.97, 1] },
  }[motionPose];

  return (
    <motion.div
      aria-hidden="true"
      className={cn("relative shrink-0 select-none", className)}
      style={{ width: size, height: size }}
      animate={reduceMotion ? { y: 0 } : stateMotion}
      transition={
        reduceMotion
          ? undefined
          : {
              duration: motionPose === "celebrate" || motionPose === "error" ? 0.7 : 6.5,
              ease: "easeInOut",
              repeat: motionPose === "celebrate" || motionPose === "error" ? 0 : Infinity,
              delay,
            }
      }
    >
      <motion.div
        className="relative size-full"
        animate={reduceMotion ? undefined : { ...lean, scale: pressed ? [0.9, 1.05, 1] : 1 }}
        transition={{ type: "spring", stiffness: 180, damping: 16 }}
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const x = (event.clientX - rect.left) / rect.width - 0.5;
          const y = (event.clientY - rect.top) / rect.height - 0.5;
          setLean({ x: x * 4, y: y * 2, rotate: x * 4 });
        }}
        onPointerLeave={() => setLean({ x: 0, y: 0, rotate: 0 })}
        onPointerDown={() => setPressed(true)}
        onPointerUp={() => setPressed(false)}
      >
        <Image
          src={src}
          alt=""
          fill
          sizes={`${size}px`}
          priority={priority}
          onError={() => {
            if (src !== fallback) setFailedSrc(resolved);
          }}
          className="object-contain"
        />
      </motion.div>
    </motion.div>
  );
}
