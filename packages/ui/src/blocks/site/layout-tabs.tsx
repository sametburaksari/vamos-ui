"use client";

import * as React from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/tabs";
import { cn } from "../../lib/cn";
import { useInheritedDir } from "./shared/use-dir";

export interface LayoutTabsItem {
  value: string;
  label: string;
  /** Server-rendered panel content. */
  panel: React.ReactNode;
  /** Edit mode: `data-field` path of the label. */
  field?: string;
}

export interface LayoutTabsProps {
  items: LayoutTabsItem[];
  orientation?: "horizontal" | "vertical";
  /** Accessible name of the tab list. */
  label?: string;
  className?: string;
}

/**
 * Tabs island of the `tabs` widget: the kit's WAI-ARIA Tabs (arrows, Home / End). Every panel is
 * force-mounted so its text is in the server HTML; inactive panels carry `hidden`.
 */
export function LayoutTabs({ items, orientation = "horizontal", label, className }: LayoutTabsProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  const dir = useInheritedDir(ref);
  const vertical = orientation === "vertical";
  const [value, setValue] = React.useState(items[0]?.value ?? "");
  return (
    <div ref={ref} className={cn("vb-tabs min-w-0", className)}>
      <Tabs value={value} onValueChange={setValue} orientation={orientation} dir={dir} className={cn(vertical && "flex-col @2xl:flex-row")}>
        <TabsList aria-label={label} className={cn(vertical && "@max-2xl:flex-row @max-2xl:border-s-0 @max-2xl:border-b")}>
          {items.map((it) => (
            <TabsTrigger key={it.value} value={it.value} data-field={it.field}>
              {it.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {items.map((it) => (
          <TabsContent key={it.value} value={it.value} forceMount hidden={it.value !== value} className="vb-tab-panel pt-1 focus-visible:outline-offset-4">
            {it.panel}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
