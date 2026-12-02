// Starts the dashboard: NestJS on Fastify, running on Bun, on one port (PORT,
// 9550 by default), which is what cloudflared points at.
import 'reflect-metadata'
import fastifyCookie from '@fastify/cookie'
import fastifyMultipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import { Logger } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify'
import { join } from 'node:path'
import { config, validateEnvironmentConfig } from '@/config'
import { mask } from '@/helpers/redact'
import { installResponseHooks } from '@/middleware/response-hooks'
import { AppModule } from '@/modules/app/app.module'
import { SsrService } from '@/modules/ssr/ssr.service'

const logger = new Logger('Bootstrapper')

async function bootstrap() {
  logger.log('Pre startup checks')
  validateEnvironmentVariables()

  logger.log('Starting Nest API')
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ bodyLimit: 1024 * 1024 }),
    { logger: config.logLevels },
  )
  app.enableShutdownHooks()

  await app.register(fastifyCookie)
  await app.register(fastifyMultipart, {
    limits: { fileSize: config.maxUploadBytes, files: 1 },
  })
  installResponseHooks(app.getHttpAdapter().getInstance())

  if (config.production) {
    // Built files have content hashes in their names, so they can be cached forever.
    await app.register(fastifyStatic, {
      root: join(config.root, 'dist/client/assets'),
      prefix: '/assets/',
      index: false,
      immutable: true,
      maxAge: '365d',
    })
  } else {
    // Development: Vite compiles the Vue app on the fly, with hot reload.
    const { createServer: createVite } = await import('vite')
    const vite = await createVite({
      configFile: join(config.root, 'vite.config.ts'),
      server: { middlewareMode: true, ws: { server: app.getHttpServer() } },
      appType: 'custom',
    })
    app.use(vite.middlewares)
    app.get(SsrService).useViteDev(vite)
  }

  await app.listen(config.port, '0.0.0.0')
}

function validateEnvironmentVariables() {
  logger.log('- Checking Environment Variables')
  const errors = validateEnvironmentConfig()
  if (errors.length)
    handleStartupError(
      'The following required environment variables are not set:',
      errors,
    )
}

function printStartupDetails() {
  logger.log('================================================')
  logger.log('Seri Games dashboard is running')
  logger.log(`Port        : ${config.port}`)
  logger.log(`Admin       : ${config.enableAdmin ? 'ON' : 'off'}`)
  logger.log(
    `Environment : ${config.production ? 'production' : 'development'}`,
  )
  logger.log(`Log level   : ${config.logLevel}`)
  logger.log(
    `AMP         : ${JSON.stringify(config.ampUrl)} as ${JSON.stringify(config.ampUsername)}, password ${mask(config.ampPassword)}`,
  )
  logger.log('================================================')
}

function handleStartupError(error: unknown, errors: string[] = []): never {
  logger.fatal('FATAL ERROR DURING STARTUP')
  logger.fatal(
    error instanceof Error ? (error.stack ?? error.message) : String(error),
  )
  for (const err of errors) logger.fatal(` - ${err}`)
  process.exit(1)
}

bootstrap()
  .then(printStartupDetails)
  .catch(err => handleStartupError(err))
