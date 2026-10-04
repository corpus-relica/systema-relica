import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { ValidationPipe } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { ConfigService } from "@nestjs/config";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);

  // Enable CORS for cross-origin requests
  app.enableCors({
    origin: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Accept",
      "x-debug-secret",
    ],
    credentials: true,
    maxAge: 3600,
  });

  // Enable global validation pipes
  app.useGlobalPipes(new ValidationPipe());

  // Setup Swagger documentation
  const config = new DocumentBuilder()
    .setTitle("Portal API Gateway")
    .setDescription(
      "Central API gateway and WebSocket router for Systema Relica\n\n" +
        "## Authentication\n" +
        "1. Use `/auth/login` endpoint with your email and password\n" +
        "2. Copy the `access_token` from the response\n" +
        '3. Click the "Authorize" button (🔓) at the top right\n' +
        '4. Paste the token (do NOT include "Bearer " prefix)\n' +
        '5. Click "Authorize" and then "Close"\n' +
        "6. All authenticated endpoints will now work with your token",
    )
    .setVersion("1.0")
    .addBearerAuth({
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
      name: "Authorization",
      description: "Enter JWT token from /auth/login (without Bearer prefix)",
      in: "header",
    })
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup("api/docs", app, document, {
    customSiteTitle: "Portal API Documentation",
    customCss: ".swagger-ui .topbar { display: none }",
    swaggerOptions: {
      persistAuthorization: true,
      tagsSorter: "alpha",
      operationsSorter: "alpha",
    },
  });

  const port = configService.get<number>("PORTAL_PORT", 2204);
  await app.listen(port);
  console.log(`🌐 Portal service listening on port ${port}`);
}
bootstrap();
