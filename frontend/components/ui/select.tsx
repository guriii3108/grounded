"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown } from "lucide-react";
import { Portal } from "./portal";
import { cn } from "../../lib/utils";

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
}

interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  id?: string;
  ariaLabel?: string;
  placeholder?: string;
  emptyText?: string;
  variant?: "field" | "pill";
  prefix?: string;
  mono?: boolean;
  className?: string;
  menuClassName?: string;
  align?: "left" | "right";
}

const ease = [0.22, 1, 0.36, 1] as const;

export function Select({
  value,
  onChange,
  options,
  id,
  ariaLabel,
  placeholder = "Select…",
  emptyText = "No options available",
  variant = "field",
  prefix,
  mono = false,
  className,
  menuClassName,
  align = "left",
}: SelectProps) {
  const generatedId = useId();
  const listboxId = `${id || generatedId}-listbox`;
  const reduceMotion = useReducedMotion();

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [portalTarget, setPortalTarget] = useState<Element | null>(null);
  const [coords, setCoords] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
  }>({ left: 0, width: 220, top: 0 });
  const [highlightedIndex, setHighlightedIndex] = useState<number>(() =>
    Math.max(
      0,
      options.findIndex((o) => o.value === value)
    )
  );

  const selectedOption = options.find((o) => o.value === value);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const minWidth = Math.max(rect.width, variant === "pill" ? 230 : rect.width);
    const estimatedHeight = Math.min(options.length * 44 + 16, 280);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < estimatedHeight && rect.top > estimatedHeight;

    const rawLeft = align === "right" ? rect.right - minWidth : rect.left;
    const clampedLeft = Math.max(
      12,
      Math.min(rawLeft, window.innerWidth - minWidth - 12)
    );

    if (openUpward) {
      setCoords({
        bottom: window.innerHeight - rect.top + 6,
        left: clampedLeft,
        width: minWidth,
      });
    } else {
      setCoords({
        top: rect.bottom + 6,
        left: clampedLeft,
        width: minWidth,
      });
    }
  }, [options.length, variant, align]);

  const openMenu = () => {
    const idx = options.findIndex((o) => o.value === value);
    setHighlightedIndex(idx >= 0 ? idx : 0);
    setPortalTarget(triggerRef.current?.closest("dialog") ?? null);
    updatePosition();
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === "ArrowDown" && options.length > 0) {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % options.length);
      } else if (e.key === "ArrowUp" && options.length > 0) {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev - 1 + options.length) % options.length);
      } else if (e.key === "Enter" && options[highlightedIndex]) {
        e.preventDefault();
        onChange(options[highlightedIndex].value);
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleReposition = (e: Event) => {
      if (e.target instanceof Node && menuRef.current?.contains(e.target)) {
        return;
      }
      updatePosition();
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [open, options, highlightedIndex, onChange, updatePosition]);

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            openMenu();
          }
        }}
        className={cn(
          "group inline-flex items-center justify-between gap-2.5 text-xs text-ink transition-all cursor-pointer outline-none select-none",
          variant === "pill"
            ? "h-9 px-3.5 rounded-full border border-hair bg-card hover:border-hair-strong hover:bg-sunk/60 shadow-xs"
            : "w-full h-10 px-3.5 rounded-[12px] border border-hair bg-sunk/60 hover:border-hair-strong",
          open && "border-ink ring-2 ring-ink/10",
          mono && "font-mono-numbers",
          className
        )}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          {prefix && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center px-1.5 rounded-full bg-sunk border border-hair text-[10px] font-mono-numbers font-medium text-mute shrink-0">
              {prefix}
            </span>
          )}
          <span className={cn("truncate", !selectedOption && "text-faint")}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "w-3.5 h-3.5 text-faint group-hover:text-ink transition-transform duration-150 shrink-0",
            open && "rotate-180 text-ink"
          )}
        />
      </button>

      <Portal container={portalTarget}>
        <AnimatePresence>
          {open && (
            <motion.div
              ref={menuRef}
              id={listboxId}
              role="listbox"
              initial={reduceMotion ? false : { opacity: 0, y: -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.14, ease }}
              style={{
                position: "fixed",
                top: coords.top,
                bottom: coords.bottom,
                left: coords.left,
                width: coords.width,
              }}
              className={cn(
                "z-[70] max-h-64 overflow-y-auto rounded-[16px] border border-hair-strong bg-card p-1.5 shadow-lift",
                menuClassName
              )}
            >
              {options.length === 0 ? (
                <div className="px-3 py-2.5 text-xs text-faint text-center select-none">
                  {emptyText}
                </div>
              ) : (
                options.map((option, idx) => {
                const isSelected = option.value === value;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={`${option.value}::${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => {
                      onChange(option.value);
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                    className={cn(
                      "w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-[11px] text-left text-xs transition-colors cursor-pointer",
                      isHighlighted || isSelected
                        ? "bg-sunk text-ink"
                        : "text-mute hover:bg-sunk/60 hover:text-ink"
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "block truncate",
                          isSelected ? "font-medium text-ink" : "",
                          mono && "font-mono-numbers"
                        )}
                      >
                        {option.label}
                      </span>
                      {option.hint && (
                        <span className="block truncate text-[11px] text-faint mt-0.5 font-sans">
                          {option.hint}
                        </span>
                      )}
                    </span>

                    <Check
                      className={cn(
                        "w-3.5 h-3.5 shrink-0 transition-opacity",
                        isSelected ? "opacity-100 text-ink" : "opacity-0"
                      )}
                    />
                  </button>
                );
              })
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </Portal>
    </>
  );
}
