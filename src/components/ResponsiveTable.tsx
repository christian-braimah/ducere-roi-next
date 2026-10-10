'use client'

import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react'
import { useIsPhone } from '@/hooks/useMediaQuery'
import { cn } from '@/lib/utils'

// Where a column goes when the table becomes a list of cards on a phone:
// - title:  the card's first line (the row's name)
// - meta:   small text under the title (a date, a source)
// - metric: a label/value pair in the card's figures grid
// - action: full width at the bottom of the card (e.g. status buttons)
// - more:   secondary figures, behind a "More details" disclosure in the card
export type MobileSlot = 'title' | 'meta' | 'metric' | 'action' | 'more'

export type ResponsiveColumn<T> = {
  key: string
  header: ReactNode
  /** The column's name in a phone card, when `header` isn't plain text. */
  label?: string
  cell: (row: T) => ReactNode
  align?: 'left' | 'right'
  mobile?: MobileSlot
  /** Extra classes for this column's cells (header and body). */
  className?: string
  /** Hover text for the header, e.g. a definition. */
  headerTitle?: string
}

type RowProps = HTMLAttributes<HTMLElement> & {
  id?: string
  /** Background for the sticky first cell, so a tinted row stays tinted behind it. */
  stickyClassName?: string
}

// One table, two layouts. From 640px it's a table whose first column stays
// put while the rest scroll sideways (with a fade at the edge while there's
// more to see). Below 640px each row is a card: its name, a line of meta,
// the figures as a small label/value grid, and any action at full width, so
// nothing important ends up off-screen, and secondary figures are a tap away.
//
// Which layout shows is decided by CSS (the `sm` breakpoint), so the first
// frame is already right on a phone. Both are rendered, one display:none, so
// neither is announced twice; row ids (scroll targets) go only on the layout
// that matches the screen.
export function ResponsiveTable<T>({
  columns,
  rows,
  rowKey,
  rowProps,
  footer,
  ariaLabel,
  className,
}: {
  columns: ResponsiveColumn<T>[]
  rows: T[]
  rowKey: (row: T) => string
  rowProps?: (row: T) => RowProps
  /** A totals row, drawn in bold below the others. */
  footer?: T
  ariaLabel?: string
  className?: string
}) {
  const isPhone = useIsPhone()
  // Ids must be unique: only the visible layout carries them.
  const withoutId = rowProps
    ? (row: T) => {
        const { id: _id, ...rest } = rowProps(row)
        void _id
        return rest
      }
    : undefined
  return (
    <>
      <ResponsiveCards
        columns={columns}
        rows={rows}
        rowKey={rowKey}
        rowProps={isPhone ? rowProps : withoutId}
        footer={footer}
        ariaLabel={ariaLabel}
        className={cn('sm:hidden', className)}
      />
      <StickyTable
        columns={columns}
        rows={rows}
        rowKey={rowKey}
        rowProps={isPhone ? withoutId : rowProps}
        footer={footer}
        ariaLabel={ariaLabel}
        className={cn('hidden sm:block', className)}
      />
    </>
  )
}

const alignClass = (align: ResponsiveColumn<unknown>['align']) => (align === 'right' ? 'text-right' : 'text-left')

function StickyTable<T>({
  columns,
  rows,
  rowKey,
  rowProps,
  footer,
  ariaLabel,
  className,
}: Parameters<typeof ResponsiveTable<T>>[0]) {
  const scroller = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState({ left: false, right: false })

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const update = () => {
      const max = el.scrollWidth - el.clientWidth
      setMore({ left: el.scrollLeft > 1, right: max - el.scrollLeft > 1 })
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => {
      el.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [rows.length, columns.length])

  const sticky = (index: number, extra?: string) =>
    index === 0
      ? cn(
          'sticky left-0 z-10 bg-card',
          more.left && 'shadow-[6px_0_6px_-6px_color-mix(in_oklch,var(--foreground)_25%,transparent)]',
          extra,
        )
      : undefined

  return (
    <div className={cn('relative w-full', className)}>
      {/* Named once: a scrollable table is a focusable region carrying the
          name (so keyboard users can scroll it); otherwise the table does. */}
      <div
        ref={scroller}
        data-slot="table-container"
        className="w-full overflow-x-auto"
        tabIndex={more.right || more.left ? 0 : undefined}
        aria-label={more.right || more.left ? ariaLabel : undefined}
        role={more.right || more.left ? 'region' : undefined}
      >
        <table data-slot="table" className="w-full caption-bottom text-sm" aria-label={more.right || more.left ? undefined : ariaLabel}>
          <thead data-slot="table-header" className="[&_tr]:border-b">
            <tr className="border-b">
              {columns.map((column, index) => (
                <th
                  key={column.key}
                  scope="col"
                  title={column.headerTitle}
                  className={cn(
                    'h-10 px-2 align-middle font-medium whitespace-nowrap text-foreground',
                    alignClass(column.align),
                    sticky(index),
                    column.className,
                  )}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody data-slot="table-body" className="[&_tr:last-child]:border-0">
            {rows.map((row) => {
              const { stickyClassName, className: rowClassName, ...props } = rowProps?.(row) ?? {}
              return (
                <tr
                  key={rowKey(row)}
                  {...props}
                  className={cn('border-b transition-colors hover:bg-muted/50', rowClassName)}
                >
                  {columns.map((column, index) => (
                    <td
                      key={column.key}
                      className={cn(
                        'p-2 align-middle whitespace-nowrap',
                        alignClass(column.align),
                        column.align === 'right' && 'tabular-nums',
                        sticky(index, stickyClassName),
                        column.className,
                      )}
                    >
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
          {footer ? (
            <tfoot data-slot="table-footer" className="border-t bg-muted/50 font-medium">
              <tr>
                {columns.map((column, index) => (
                  <td
                    key={column.key}
                    className={cn(
                      'p-2 align-middle font-semibold whitespace-nowrap',
                      alignClass(column.align),
                      column.align === 'right' && 'tabular-nums',
                      index === 0 && 'sticky left-0 z-10 bg-[color-mix(in_oklch,var(--muted)_50%,var(--card))]',
                      column.className,
                    )}
                  >
                    {column.cell(footer)}
                  </td>
                ))}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      {/* More columns to the right: a soft fade at the edge says so. */}
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-card to-transparent transition-opacity',
          more.right ? 'opacity-100' : 'opacity-0',
        )}
      />
    </div>
  )
}

function columnLabel<T>(column: ResponsiveColumn<T>): ReactNode {
  return column.label ?? column.header
}

function ResponsiveCards<T>({ columns, rows, rowKey, rowProps, footer, ariaLabel, className }: Parameters<typeof ResponsiveTable<T>>[0]) {
  const slot = (column: ResponsiveColumn<T>, index: number): MobileSlot =>
    column.mobile ?? (index === 0 ? 'title' : 'metric')
  const titles = columns.filter((c, i) => slot(c, i) === 'title')
  const metas = columns.filter((c, i) => slot(c, i) === 'meta')
  const metrics = columns.filter((c, i) => slot(c, i) === 'metric')
  const actions = columns.filter((c, i) => slot(c, i) === 'action')
  const extras = columns.filter((c, i) => slot(c, i) === 'more')

  const figures = (list: ResponsiveColumn<T>[], row: T, isFooter: boolean) => (
    <dl className={cn('grid gap-x-3 gap-y-2', list.length === 1 ? 'grid-cols-1' : list.length === 2 || list.length === 4 ? 'grid-cols-2' : 'grid-cols-3')}>
      {list.map((column) => (
        <div key={column.key} className="flex min-w-0 flex-col gap-0.5">
          <dt className="truncate text-xs text-muted-foreground">{columnLabel(column)}</dt>
          <dd className={cn('min-w-0 text-sm font-medium tabular-nums break-words', isFooter && 'font-semibold')}>
            {column.cell(row)}
          </dd>
        </div>
      ))}
    </dl>
  )

  const card = (row: T, isFooter: boolean) => (
    <>
      {titles.length > 0 ? (
        <div className="flex min-w-0 flex-col gap-0.5 font-medium break-words">
          {titles.map((column) => (
            <div key={column.key} className="min-w-0">
              {column.cell(row)}
            </div>
          ))}
        </div>
      ) : null}
      {metas.length > 0 && !isFooter ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {metas.map((column) => (
            <span key={column.key} className="inline-flex items-center gap-1">
              {column.cell(row)}
            </span>
          ))}
        </div>
      ) : null}
      {metrics.length > 0 ? figures(metrics, row, isFooter) : null}
      {extras.length > 0 ? (
        <details className="group -mx-1 rounded-md">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-1 rounded-md px-1 text-xs font-medium text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">More details</span>
            <span className="hidden group-open:inline">Fewer details</span>
            <svg aria-hidden viewBox="0 0 16 16" className="size-3.5 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.75">
              <path d="m4 6 4 4 4-4" />
            </svg>
          </summary>
          <div className="px-1 pt-1 pb-1">{figures(extras, row, isFooter)}</div>
        </details>
      ) : null}
      {actions.length > 0 && !isFooter ? (
        <div className="flex flex-col gap-2 border-t pt-3">
          {actions.map((column) => (
            <div key={column.key} className="min-w-0">
              {column.cell(row)}
            </div>
          ))}
        </div>
      ) : null}
    </>
  )

  return (
    <ul className={cn('flex flex-col gap-3', className)} aria-label={ariaLabel}>
      {rows.map((row) => {
        const { stickyClassName: _sticky, className: rowClassName, ...props } = rowProps?.(row) ?? {}
        void _sticky
        return (
          <li
            key={rowKey(row)}
            {...props}
            className={cn('flex flex-col gap-3 rounded-lg border bg-card p-3', rowClassName)}
          >
            {card(row, false)}
          </li>
        )
      })}
      {footer ? <li className="flex flex-col gap-3 rounded-lg bg-muted/60 p-3">{card(footer, true)}</li> : null}
    </ul>
  )
}
