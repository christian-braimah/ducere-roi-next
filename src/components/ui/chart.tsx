"use client"

import * as React from "react"
import * as RechartsPrimitive from "recharts"

import { cn } from "@/lib/utils"

export type ChartConfig = {
  [key: string]: {
    label?: React.ReactNode
    color?: string
  }
}

const ChartContext = React.createContext<{ config: ChartConfig } | null>(null)

function useChart() {
  const context = React.useContext(ChartContext)
  if (!context) {
    throw new Error("useChart must be used within a <ChartContainer />")
  }
  return context
}

function ChartContainer({
  id,
  className,
  children,
  config,
  ...props
}: React.ComponentProps<"div"> & {
  config: ChartConfig
  children: React.ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>["children"]
}) {
  const uniqueId = React.useId()
  const chartId = `chart-${id || uniqueId.replace(/:/g, "")}`

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-chart={chartId}
        className={cn(
          "flex aspect-[16/7] min-h-[220px] w-full justify-center text-xs",
          "[&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line]:stroke-border",
          "[&_.recharts-tooltip-cursor]:stroke-muted-foreground [&_.recharts-curve.recharts-tooltip-cursor]:stroke-muted-foreground",
          "[&_.recharts-dot[stroke='#fff']]:stroke-card [&_.recharts-legend-item-text]:text-muted-foreground",
          className,
        )}
        {...props}
      >
        <ChartStyle id={chartId} config={config} />
        <RechartsPrimitive.ResponsiveContainer>
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  )
}

function ChartStyle({ id, config }: { id: string; config: ChartConfig }) {
  const colorConfig = Object.entries(config).filter(([, item]) => item.color)

  if (!colorConfig.length) {
    return null
  }

  return (
    <style
      dangerouslySetInnerHTML={{
        __html: `
[data-chart=${id}] {
${colorConfig.map(([key, item]) => `  --color-${key.replace(/[^a-zA-Z0-9_-]/g, "-")}: ${item.color};`).join("\n")}
}
`,
      }}
    />
  )
}

const ChartTooltip = RechartsPrimitive.Tooltip

function ChartTooltipContent({
  active,
  payload,
  label,
  className,
  labelFormatter,
  valueFormatter,
}: React.ComponentProps<"div"> & {
  active?: boolean
  payload?: Array<{
    name?: string
    dataKey?: string | number
    value?: number | string
    color?: string
  }>
  label?: string | number
  labelFormatter?: (label: string | number | undefined) => React.ReactNode
  valueFormatter?: (value: number | string | undefined) => React.ReactNode
}) {
  const { config } = useChart()

  if (!active || !payload?.length) {
    return null
  }

  return (
    <div
      className={cn(
        "grid min-w-32 gap-1.5 rounded-[3px] border border-border bg-popover px-2.5 py-2 text-xs text-popover-foreground shadow-sm",
        className,
      )}
    >
      {label !== undefined ? (
        <div className="font-medium text-foreground">
          {labelFormatter ? labelFormatter(label) : label}
        </div>
      ) : null}
      <div className="grid gap-1">
        {payload.map((item) => {
          const key = String(item.dataKey || item.name || "")
          const itemConfig = config[key]
          return (
            <div key={key} className="flex min-w-0 items-center gap-2">
              <span
                className="h-2 w-2 shrink-0 rounded-[2px]"
                style={{ backgroundColor: item.color || itemConfig?.color }}
              />
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {itemConfig?.label || item.name || key}
              </span>
              <span className="font-mono font-medium tabular-nums text-foreground">
                {valueFormatter ? valueFormatter(item.value) : item.value}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export { ChartContainer, ChartTooltip, ChartTooltipContent }
