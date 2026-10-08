'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ChevronDown, Search } from 'lucide-react'
import type { MonthLead } from '@/services/overviewService'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'

/** A multi-select filter over the values `valueOf` gives each lead. */
export type LeadFilter = { key: string; label: string; valueOf: (lead: MonthLead) => string[] }

const matchesSearch = (lead: MonthLead, query: string) =>
  [lead.name, lead.email, lead.phone].some((field) => field?.toLowerCase().includes(query))

// One dropdown of checkboxes; options are the values present in the rows.
function FilterMenu({
  label,
  options,
  selected,
  onChange,
}: {
  label: string
  options: string[]
  selected: string[]
  onChange: (next: string[]) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button type="button" variant="outline" size="sm" />}
        className={cn('bg-card', selected.length > 0 && 'border-foreground/40')}
      >
        {label}
        {selected.length > 0 ? <span className="text-muted-foreground">· {selected.length}</span> : null}
        <ChevronDown data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-48">
        {options.map((option) => (
          <DropdownMenuCheckboxItem
            key={option}
            checked={selected.includes(option)}
            onCheckedChange={(checked) =>
              onChange(checked ? [...selected, option] : selected.filter((value) => value !== option))
            }
          >
            {option}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// A row of filters above a leads table: a search box and one dropdown per
// filter. Choices live in the URL (`<prefix>.<key>`, comma-separated), so a
// filtered view can be shared or bookmarked. Filtering happens on the rows
// already loaded. `children` renders the filtered rows.
export function LeadFilterBar({
  prefix,
  filters,
  leads,
  children,
}: {
  prefix: string
  filters: LeadFilter[]
  leads: MonthLead[]
  children: (filtered: MonthLead[]) => ReactNode
}) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const [query, setQuery] = useState(searchParams.get(`${prefix}.q`) ?? '')

  const selectedOf = (key: string) => searchParams.get(`${prefix}.${key}`)?.split(',').filter(Boolean) ?? []

  function update(changes: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString())
    for (const [key, value] of Object.entries(changes)) {
      if (value) params.set(`${prefix}.${key}`, value)
      else params.delete(`${prefix}.${key}`)
    }
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }

  const options = useMemo(
    () =>
      Object.fromEntries(
        filters.map((filter) => [filter.key, [...new Set(leads.flatMap(filter.valueOf))].sort((a, b) => a.localeCompare(b))]),
      ),
    [filters, leads],
  )

  const search = query.trim().toLowerCase()
  const active = filters.filter((filter) => selectedOf(filter.key).length > 0)
  const filtered = leads.filter(
    (lead) =>
      (!search || matchesSearch(lead, search)) &&
      active.every((filter) => filter.valueOf(lead).some((value) => selectedOf(filter.key).includes(value))),
  )
  const isFiltering = Boolean(search) || active.length > 0

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-56">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Search by name, email or phone"
            placeholder="Search leads"
            className="h-8 bg-card pl-8"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              update({ q: e.target.value.trim() || null })
            }}
          />
        </div>
        {filters.map((filter) =>
          options[filter.key].length > 0 ? (
            <FilterMenu
              key={filter.key}
              label={filter.label}
              options={options[filter.key]}
              selected={selectedOf(filter.key)}
              onChange={(next) => update({ [filter.key]: next.join(',') || null })}
            />
          ) : null,
        )}
        {isFiltering ? (
          <div className="flex items-center gap-3 text-xs text-muted-foreground sm:ml-auto">
            <span>
              Showing {filtered.length} of {leads.length}
            </span>
            <button
              type="button"
              className="underline-offset-4 hover:text-foreground hover:underline"
              onClick={() => {
                setQuery('')
                update(Object.fromEntries(['q', ...filters.map((f) => f.key)].map((key) => [key, null])))
              }}
            >
              Clear filters
            </button>
          </div>
        ) : null}
      </div>
      {filtered.length > 0 ? children(filtered) : <p className="text-muted-foreground">No leads match these filters.</p>}
    </div>
  )
}
