/** Who a request comes from. Set on every request by AccessGuard (guards/access.guard.ts). */
export type Access = { role: 'admin' } | { role: 'friend'; key: string }

declare module 'fastify' {
  interface FastifyRequest {
    access: Access
  }
}
