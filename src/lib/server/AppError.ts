// A regular Error tagged with an HTTP status code. Throwing
// `new AppError(404, 'Project not found')` anywhere inside a route handler
// wrapped by `withApi` lets the response carry that exact status code and
// message instead of a generic 500.
export class AppError extends Error {
  statusCode: number

  constructor(statusCode: number, message: string) {
    super(message)
    this.statusCode = statusCode
  }
}
