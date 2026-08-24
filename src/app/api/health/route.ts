import { NextResponse } from 'next/server'

// GET /api/health — a plain liveness check, unauthenticated so uptime
// monitors/load balancers can hit it.
export async function GET() {
  return NextResponse.json({ status: 'Server Running - Health OK', uptime: process.uptime() })
}
