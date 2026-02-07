import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  
  const port = process.env.RELICA_CLARITY2_API_PORT || 3001;
  
  console.log(`🔍 Starting Clarity2 service on port ${port}`);
  console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
  
  await app.listen(port);
  
  console.log(`✅ Clarity2 service started successfully on port ${port}`);
}

bootstrap().catch((error) => {
  console.error('❌ Failed to start Clarity2 service:', error);
  process.exit(1);
});