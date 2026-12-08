import * as React from "react"
import * as SelectPrimitive from "@radix-ui/react-select"
import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from "lucide-react"
import { cn } from "../../lib/cn"
import { NajmThemeContainerCtx } from "../../theme/provider"
import { useNajmPortalLayerStyles } from "../../theme/portal-layer"
import { useNajmComponentStyle } from "../../theme/design-provider"
import { resolveRadiusValue } from "../../theme/design-types"
import { useNajmScrollViewport } from "./scroll"

function Select({ ...props }: React.ComponentProps<typeof SelectPrimitive.Root>) {
  return <SelectPrimitive.Root data-slot="select" {...props} />
}
function SelectGroup({ ...props }: React.ComponentProps<typeof SelectPrimitive.Group>) {
  return <SelectPrimitive.Group data-slot="select-group" {...props} />
}
function SelectValue({ ...props }: React.ComponentProps<typeof SelectPrimitive.Value>) {
  return <SelectPrimitive.Value data-slot="select-value" {...props} />
}
function SelectTrigger({ className, children, ...props }: React.ComponentProps<typeof SelectPrimitive.Trigger>) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      className={cn(
        "border-input data-[placeholder]:text-muted-foreground [&_svg:not([class*='text-'])]:text-muted-foreground flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-md border bg-transparent px-3 py-2 text-sm whitespace-nowrap shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-1.5 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDownIcon className="size-4 opacity-50" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}
function SelectScrollUpButton({ className, ...props }: React.ComponentProps<typeof SelectPrimitive.ScrollUpButton>) {
  return (
    <SelectPrimitive.ScrollUpButton data-slot="select-scroll-up-button" className={cn("flex cursor-default items-center justify-center py-1", className)} {...props}>
      <ChevronUpIcon className="size-4" />
    </SelectPrimitive.ScrollUpButton>
  )
}
function SelectScrollDownButton({ className, ...props }: React.ComponentProps<typeof SelectPrimitive.ScrollDownButton>) {
  return (
    <SelectPrimitive.ScrollDownButton data-slot="select-scroll-down-button" className={cn("flex cursor-default items-center justify-center py-1", className)} {...props}>
      <ChevronDownIcon className="size-4" />
    </SelectPrimitive.ScrollDownButton>
  )
}
/**
 * Whether the press now ending began in the open list. Radix picks an item on
 * a mouse's pointerup, so a list opened by a press on the trigger picked the
 * item the release fell on whenever the list opened under the pointer (pushed
 * over its trigger near the edge of the screen). An item is now picked by a
 * press and release on it, never by the release of the press that opened it.
 */
const SelectPressContext = React.createContext<React.RefObject<boolean> | null>(null)

/** The list's items, remounted at each opening, so every opening starts with no press in it. */
function SelectList({ children }: { children: React.ReactNode }) {
  const pressed = React.useRef(false)
  return (
    <SelectPressContext.Provider value={pressed}>
      <div className="p-1" onPointerDown={() => { pressed.current = true }}>{children}</div>
    </SelectPressContext.Provider>
  )
}

function SelectContent({ className, children, position = "popper", style, ...props }: React.ComponentProps<typeof SelectPrimitive.Content>) {
  const container = React.useContext(NajmThemeContainerCtx);
  const recipe = useNajmComponentStyle("select");
  const contentSlot = recipe?.slots?.content;
  const borderWidth = contentSlot?.borderWidth ?? recipe?.borderWidth;
  const radius = resolveRadiusValue(contentSlot?.radius ?? recipe?.radius);
  const recipeStyle: React.CSSProperties = {
    ...(radius ? { borderRadius: radius } : {}),
    ...(borderWidth !== undefined
      ? {
          borderWidth,
          borderStyle: borderWidth === "0" ? "none" : "solid",
          borderColor: "var(--border)",
        }
      : {}),
  };
  const { hostRef, viewportRef } = useNajmScrollViewport<HTMLDivElement>();
  useNajmPortalLayerStyles();

  return (
    <SelectPrimitive.Portal container={container ?? undefined}>
      <SelectPrimitive.Content
        ref={hostRef}
        data-slot="select-content"
        className={cn(
          "bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 relative z-[10000] max-h-(--radix-select-content-available-height) min-w-[8rem] overflow-hidden rounded-md shadow-md",
          position === "popper" && "data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1 w-[var(--radix-select-trigger-width)]",
          contentSlot?.className,
          className
        )}
        style={{ ...recipeStyle, ...style }}
        position={position}
        {...props}
      >
        <SelectPrimitive.Viewport
          ref={viewportRef}
          className={cn(
            "max-h-[var(--radix-select-content-available-height)] overflow-x-hidden",
            position === "popper" && "h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]",
          )}
        >
          <SelectList>{children}</SelectList>
        </SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  )
}
function SelectLabel({ className, ...props }: React.ComponentProps<typeof SelectPrimitive.Label>) {
  return <SelectPrimitive.Label data-slot="select-label" className={cn("text-muted-foreground px-2 py-1.5 text-xs", className)} {...props} />
}
function SelectItem({ className, children, onPointerUp, ...props }: React.ComponentProps<typeof SelectPrimitive.Item>) {
  const pressed = React.useContext(SelectPressContext)
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      onPointerUp={(event) => {
        // The release of the press that opened the list: Radix skips a prevented pointerup.
        if (pressed && !pressed.current && event.pointerType === "mouse") {
          event.preventDefault()
          return
        }
        onPointerUp?.(event)
      }}
      className={cn("focus:bg-accent focus:text-accent-foreground [&_svg:not([class*='text-'])]:text-muted-foreground relative flex w-full cursor-pointer items-center gap-2 rounded-sm py-1.5 pe-8 ps-2 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2", className)}
      {...props}
    >
      <span className="absolute end-2 flex size-3.5 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <CheckIcon className="size-4" />
        </SelectPrimitive.ItemIndicator>
      </span>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  )
}
function SelectSeparator({ className, ...props }: React.ComponentProps<typeof SelectPrimitive.Separator>) {
  return <SelectPrimitive.Separator data-slot="select-separator" className={cn("bg-muted pointer-events-none -mx-1 my-1 h-px", className)} {...props} />
}

export { Select, SelectGroup, SelectValue, SelectTrigger, SelectContent, SelectLabel, SelectItem, SelectSeparator, SelectScrollUpButton, SelectScrollDownButton }
