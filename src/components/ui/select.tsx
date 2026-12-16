"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface SelectContextType {
  value: string;
  onValueChange: (value: string) => void;
  open: boolean;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  itemsMap: Map<string, React.ReactNode>;
  disabled?: boolean;
}

const SelectContext = React.createContext<SelectContextType | undefined>(undefined);

function extractSelectItemsMap(
  node: React.ReactNode,
  map: Map<string, React.ReactNode> = new Map()
): Map<string, React.ReactNode> {
  React.Children.forEach(node, (child) => {
    if (!React.isValidElement(child)) return;
    const props = child.props as { value?: unknown; children?: React.ReactNode };
    const compType = child.type as { displayName?: string };
    const isSelectItem = child.type === SelectItem || compType?.displayName === "SelectItem";
    if (isSelectItem && typeof props.value === "string" && props.children !== undefined) {
      map.set(props.value, props.children);
    }
    if (props.children) {
      extractSelectItemsMap(props.children, map);
    }
  });
  return map;
}

function useSelect() {
  const context = React.useContext(SelectContext);
  if (!context) {
    throw new Error("useSelect must be used within a <Select>");
  }
  return context;
}

export interface SelectProps {
  children: React.ReactNode;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  className?: string;
}

export function Select({
  children,
  value: controlledValue,
  defaultValue = "",
  onValueChange,
  open: controlledOpen,
  onOpenChange,
  disabled = false,
  className,
}: SelectProps) {
  const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue);
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);

  const value = controlledValue !== undefined ? controlledValue : uncontrolledValue;
  const open = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen;

  const itemsMap = React.useMemo(() => extractSelectItemsMap(children), [children]);

  const handleValueChange = React.useCallback(
    (newValue: string) => {
      if (controlledValue === undefined) {
        setUncontrolledValue(newValue);
      }
      onValueChange?.(newValue);
    },
    [controlledValue, onValueChange]
  );

  const setOpen = React.useCallback(
    (val: React.SetStateAction<boolean>) => {
      const next = typeof val === "function" ? val(open) : val;
      if (controlledOpen === undefined) {
        setUncontrolledOpen(next);
      }
      onOpenChange?.(next);
    },
    [controlledOpen, open, onOpenChange]
  );

  return (
    <SelectContext.Provider
      value={{
        value,
        onValueChange: handleValueChange,
        open,
        setOpen,
        triggerRef,
        itemsMap,
        disabled,
      }}
    >
      <div className={cn("relative", className)}>{children}</div>
    </SelectContext.Provider>
  );
}

export interface SelectTriggerProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {}

export const SelectTrigger = React.forwardRef<HTMLButtonElement, SelectTriggerProps>(
  ({ className, children, disabled: triggerDisabled, onClick, onKeyDown, ...props }, ref) => {
    const { open, setOpen, triggerRef, disabled: contextDisabled } = useSelect();
    const disabled = triggerDisabled || contextDisabled;

    return (
      <button
        type="button"
        disabled={disabled}
        ref={(node) => {
          triggerRef.current = node;
          if (typeof ref === "function") ref(node);
          else if (ref) (ref as React.MutableRefObject<HTMLButtonElement | null>).current = node;
        }}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={(e) => {
          onClick?.(e);
          if (!disabled && !e.defaultPrevented) setOpen((prev) => !prev);
        }}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          if (disabled || e.defaultPrevented) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!open) setOpen(true);
          }
        }}
        className={cn(
          "flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors placeholder:text-muted-foreground focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25 focus-visible:ring-offset-0 disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        {...props}
      >
        {children}
        <ChevronDown
          className={cn(
            "h-4 w-4 opacity-50 ml-2 shrink-0 transition-transform duration-200",
            open && "rotate-180"
          )}
        />
      </button>
    );
  }
);
SelectTrigger.displayName = "SelectTrigger";

export interface SelectValueProps {
  placeholder?: string;
  className?: string;
  children?: React.ReactNode;
}

export function SelectValue({ placeholder, className, children }: SelectValueProps) {
  const { value, itemsMap } = useSelect();
  const hasMatched = itemsMap.has(value);
  const matchedNode = hasMatched ? itemsMap.get(value) : undefined;
  const displayText =
    children !== undefined && children !== null
      ? children
      : hasMatched
      ? matchedNode
      : placeholder || "";

  return (
    <span
      className={cn(
        "truncate text-left block w-full",
        !hasMatched && !children && "text-muted-foreground",
        className
      )}
    >
      {displayText}
    </span>
  );
}

export interface SelectContentProps extends React.HTMLAttributes<HTMLDivElement> {
  align?: "start" | "center" | "end";
}

export const SelectContent = React.forwardRef<HTMLDivElement, SelectContentProps>(
  ({ className, align = "start", style, children, ...props }, ref) => {
    const { open, setOpen, triggerRef } = useSelect();
    const contentRef = React.useRef<HTMLDivElement | null>(null);
    const [coords, setCoords] = React.useState<{
      top: number;
      left: number;
      minWidth: number;
      ready: boolean;
    }>({ top: -9999, left: -9999, minWidth: 128, ready: false });

    const updatePosition = React.useCallback(() => {
      if (typeof window === "undefined") return;
      const triggerEl = triggerRef.current;
      const contentEl = contentRef.current;
      if (!triggerEl || !contentEl) return;

      const tRect = triggerEl.getBoundingClientRect();
      const cRect = contentEl.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 8;
      const offset = 4;

      const minWidth = Math.max(tRect.width, 128);
      const effectiveW = Math.max(cRect.width, minWidth);

      let left = tRect.left;
      if (align === "center") {
        left = tRect.left + tRect.width / 2 - effectiveW / 2;
      } else if (align === "end") {
        left = tRect.right - effectiveW;
      }
      left = Math.max(margin, Math.min(left, vw - effectiveW - margin));

      let top = tRect.bottom + offset;
      if (top + cRect.height > vh - margin && tRect.top - offset - cRect.height >= margin) {
        top = tRect.top - offset - cRect.height;
      } else if (top + cRect.height > vh - margin) {
        top = Math.max(margin, vh - cRect.height - margin);
      }

      setCoords({ top, left, minWidth, ready: true });
    }, [align, triggerRef]);

    React.useLayoutEffect(() => {
      if (!open) {
        setCoords({ top: -9999, left: -9999, minWidth: 128, ready: false });
        return;
      }
      updatePosition();
      const raf = requestAnimationFrame(() => {
        updatePosition();
        // Focus active or first enabled option for immediate keyboard navigation
        const container = contentRef.current;
        if (container) {
          const selected = container.querySelector<HTMLElement>(
            '[role="option"][aria-selected="true"]:not([aria-disabled="true"])'
          );
          const first = container.querySelector<HTMLElement>(
            '[role="option"]:not([aria-disabled="true"])'
          );
          (selected || first)?.focus({ preventScroll: true });
        }
      });
      window.addEventListener("resize", updatePosition);
      window.addEventListener("scroll", updatePosition, true);
      return () => {
        cancelAnimationFrame(raf);
        window.removeEventListener("resize", updatePosition);
        window.removeEventListener("scroll", updatePosition, true);
      };
    }, [open, updatePosition]);

    React.useEffect(() => {
      if (!open) return;

      const handleClickOutside = (event: MouseEvent) => {
        const target = event.target as Node;
        if (
          contentRef.current &&
          !contentRef.current.contains(target) &&
          (!triggerRef.current || !triggerRef.current.contains(target))
        ) {
          setOpen(false);
        }
      };

      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          triggerRef.current?.focus();
          return;
        }
        const container = contentRef.current;
        if (!container) return;
        const options = Array.from(
          container.querySelectorAll<HTMLElement>(
            '[role="option"]:not([aria-disabled="true"])'
          )
        );
        if (options.length === 0) return;

        const currentIdx = options.findIndex((el) => el === document.activeElement);
        if (event.key === "ArrowDown") {
          event.preventDefault();
          const next = options[(currentIdx + 1) % options.length];
          next?.focus();
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          const prev = options[(currentIdx - 1 + options.length) % options.length];
          prev?.focus();
        } else if (event.key === "Home") {
          event.preventDefault();
          options[0]?.focus();
        } else if (event.key === "End") {
          event.preventDefault();
          options[options.length - 1]?.focus();
        }
      };

      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleKeyDown, true);

      return () => {
        document.removeEventListener("mousedown", handleClickOutside);
        document.removeEventListener("keydown", handleKeyDown, true);
      };
    }, [open, setOpen, triggerRef]);

    if (!open || typeof document === "undefined") return null;

    return createPortal(
      <div
        ref={(node) => {
          contentRef.current = node;
          if (typeof ref === "function") ref(node);
          else if (ref) (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
        }}
        role="listbox"
        data-portal-popup="true"
        style={{
          position: "fixed",
          top: `${coords.top}px`,
          left: `${coords.left}px`,
          minWidth: `${coords.minWidth}px`,
          visibility: coords.ready ? "visible" : "hidden",
          ...style,
        }}
        className={cn(
          "z-[70] pointer-events-auto max-h-60 max-w-[calc(100vw-1rem)] overflow-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95",
          className
        )}
        {...props}
      >
        {children}
      </div>,
      document.body
    );
  }
);
SelectContent.displayName = "SelectContent";

export interface SelectItemProps extends React.HTMLAttributes<HTMLDivElement> {
  value: string;
  disabled?: boolean;
}

export const SelectItem = React.forwardRef<HTMLDivElement, SelectItemProps>(
  ({ className, children, value: itemValue, disabled = false, onClick, onKeyDown, ...props }, ref) => {
    const { value, onValueChange, setOpen, triggerRef } = useSelect();
    const isSelected = value === itemValue;

    const selectThis = () => {
      if (disabled) return;
      onValueChange(itemValue);
      setOpen(false);
      triggerRef.current?.focus();
    };

    const handleSelect = (e: React.MouseEvent<HTMLDivElement>) => {
      onClick?.(e);
      if (disabled || e.defaultPrevented) return;
      selectThis();
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      onKeyDown?.(e);
      if (disabled || e.defaultPrevented) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectThis();
      }
    };

    return (
      <div
        ref={ref}
        role="option"
        tabIndex={disabled ? undefined : -1}
        aria-selected={isSelected}
        aria-disabled={disabled || undefined}
        onClick={handleSelect}
        onKeyDown={handleKeyDown}
        className={cn(
          "relative flex w-full cursor-pointer select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
          isSelected && "bg-accent/50 font-medium",
          disabled && "pointer-events-none opacity-50",
          className
        )}
        {...props}
      >
        <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
          {isSelected && <Check className="h-4 w-4" />}
        </span>
        <span className="truncate">{children}</span>
      </div>
    );
  }
);
SelectItem.displayName = "SelectItem";

export function SelectGroup({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("p-1", className)} {...props}>
      {children}
    </div>
  );
}

export function SelectLabel({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("px-2 py-1.5 text-xs font-semibold text-muted-foreground", className)} {...props}>
      {children}
    </div>
  );
}
