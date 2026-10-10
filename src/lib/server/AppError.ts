// A regular Error tagged with an HTTP status code. Throwing
// `new AppError(404, 'Project not found')` anywhere inside a route handler
// wrapped by `withApi` lets the response carry that exact status code and
// message instead of a generic 500. The message is sent to the browser, so
// it must be written by us, never copied from an upstream API's response.
//
// `upstreamStatus` records the HTTP status a third-party API answered with
// when this error stands for that failure (see upstreamReason.ts).
export class AppError extends Error {
  statusCode: number
  upstreamStatus?: number

  constructor(statusCode: number, message: string, options: { upstreamStatus?: number } = {}) {
    super(message)
    this.statusCode = statusCode
    if (options.upstreamStatus !== undefined) this.upstreamStatus = options.upstreamStatus
  }
}
