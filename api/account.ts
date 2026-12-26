import { forward } from '../gateway/proxy.js'

export function POST(request: Request) {
  return forward(request, 'account')
}
