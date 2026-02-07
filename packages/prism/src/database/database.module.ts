import { Module, Global } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PostgresService } from './postgres.service';
import { UsersModule } from './users/users.module';
import { User } from './entities/user.entity';
import { GellishEntity } from './entities/gellish-entity.entity';
import { FactEntity } from './entities/fact.entity';

@Global()
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get('POSTGRES_HOST', 'localhost'),
        port: configService.get('POSTGRES_PORT', 5432),
        username: configService.get('POSTGRES_USER', 'postgres'),
        password: configService.get('POSTGRES_PASSWORD', 'password'),
        database: configService.get('POSTGRES_DB', 'postgres'),
        entities: [User, GellishEntity, FactEntity],
        synchronize: false, // Don't auto-sync in production
        logging: configService.get('NODE_ENV') === 'development',
      }),
      inject: [ConfigService],
    }),
    TypeOrmModule.forFeature([GellishEntity, FactEntity]),
    UsersModule,
  ],
  providers: [
    PostgresService,
  ],
  exports: [
    PostgresService,
    UsersModule,
    TypeOrmModule,
  ],
})
export class DatabaseModule {}