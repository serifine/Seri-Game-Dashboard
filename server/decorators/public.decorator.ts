import { SetMetadata } from '@nestjs/common'

export const IS_PUBLIC = 'isPublic'

/** Skips the access guard: anyone may call this route, without a share key. */
export const Public = () => SetMetadata(IS_PUBLIC, true)
