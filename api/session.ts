import { forward } from '../gateway/proxy.js'

export function GET(request: Request) {
  return forward(request, 'session')
}

export function DELETE(request: Request) {
  return forward(request, 'session')
}
