import { applyDecorators, UseGuards } from '@nestjs/common'
import { AdminGuard } from '@/guards/admin.guard'

/** Admins only. Everyone else, and everyone when ENABLE_ADMIN is off, gets a 404. */
export const AdminOnly = () => applyDecorators(UseGuards(AdminGuard))
