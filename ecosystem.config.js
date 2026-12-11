/**
 * PM2 Ecosystem Configuration for Systema Relica
 *
 * Usage:
 *   pm2 start ecosystem.config.js
 *   pm2 stop all
 *   pm2 restart all
 *   pm2 logs
 *   pm2 monit
 *
 * Logs: merge_logs keeps each app on one file per stream
 * (~/.pm2/logs/<app>-out.log, <app>-error.log). Without it PM2 suffixes the
 * process id, and since every deploy recreates the apps (new ids), each deploy
 * left a new set of files that pm2-logrotate never touches (#1085).
 *
 * Prerequisites:
 *   - Databases running (yarn start:databases)
 *   - Services built (yarn build)
 *   - Environment configured (.env.stage or .env.local)
 */

// Load environment variables from .env.stage or .env.local
require('dotenv').config({ path: '.env.stage' });
require('dotenv').config({ path: '.env.local' });

module.exports = {
  apps: [
    // ===========================================
    // Archivist - Data Layer (start first)
    // ===========================================
    {
      name: 'archivist',
      script: 'dist/main.js',
      cwd: './packages/archivist',
      instances: 1,
      autorestart: true,
      watch: false,
      merge_logs: true,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
        // Database connections
        REDIS_URL: process.env.REDIS_URL || 'redis://localhost:6379',
        REDIS_PASSWORD: process.env.REDIS_PASSWORD || 'redis',
        POSTGRES_HOST: process.env.POSTGRES_HOST || 'localhost',
        POSTGRES_PORT: process.env.POSTGRES_PORT || 5432,
        POSTGRES_USER: process.env.POSTGRES_USER || 'postgres',
        POSTGRES_PASSWORD: process.env.POSTGRES_PASSWORD || 'password',
        POSTGRES_DB: process.env.POSTGRES_DB || 'postgres',
        // Embeddings (#962): Archivist's only call to another service
        NOUS_HOST: 'localhost',
        NOUS_PORT: 3006
      }
    },

    // ===========================================
    // Clarity2 - Semantic Object Mapper
    // ===========================================
    {
      name: 'clarity2',
      script: 'dist/main.js',
      cwd: './packages/clarity2',
      instances: 1,
      autorestart: true,
      watch: false,
      merge_logs: true,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        RELICA_CLARITY2_API_PORT: 3001,
        PORT: 3001,
        // Service connections
        ARCHIVIST_HOST: 'localhost',
        ARCHIVIST_PORT: 3000
      }
    },

    // ===========================================
    // Aperture - Environment Manager
    // ===========================================
    {
      name: 'aperture',
      script: 'dist/main.js',
      cwd: './packages/aperture',
      instances: 1,
      autorestart: true,
      watch: false,
      merge_logs: true,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        APERTURE_PORT: 3003,
        PORT: 3003,
        // Database connections
        DB_HOST: process.env.POSTGRES_HOST || 'localhost',
        DB_PORT: process.env.POSTGRES_PORT || 5432,
        DB_USERNAME: process.env.POSTGRES_USER || 'postgres',
        DB_PASSWORD: process.env.POSTGRES_PASSWORD || 'password',
        DB_DATABASE: process.env.POSTGRES_DB || 'postgres',
        // Service connections
        ARCHIVIST_HOST: 'localhost',
        ARCHIVIST_PORT: 3000
      }
    },

    // ===========================================
    // Shutter - Authentication Service
    // ===========================================
    {
      name: 'shutter',
      script: 'dist/main.js',
      cwd: './packages/shutter',
      instances: 1,
      autorestart: true,
      watch: false,
      merge_logs: true,
      max_memory_restart: '256M',
      env: {
        NODE_ENV: 'production',
        PORT: 3004,
        // Database connections
        POSTGRES_HOST: process.env.POSTGRES_HOST || 'localhost',
        POSTGRES_PORT: process.env.POSTGRES_PORT || 5432,
        POSTGRES_USER: process.env.POSTGRES_USER || 'postgres',
        POSTGRES_PASSWORD: process.env.POSTGRES_PASSWORD || 'password',
        POSTGRES_DB: process.env.POSTGRES_DB || 'postgres',
        // Security
        JWT_SECRET: process.env.JWT_SECRET || 'development-secret-change-in-production'
      }
    },

    // ===========================================
    // Prism - System Initializer
    // ===========================================
    {
      name: 'prism',
      script: 'dist/main.js',
      cwd: './packages/prism',
      instances: 1,
      autorestart: true,
      watch: false,
      merge_logs: true,
      max_memory_restart: '2G',
      env: {
        NODE_ENV: 'production',
        PRISM_PORT: 3005,
        PORT: 3005,
        // Database connections
        REDIS_URL: process.env.REDIS_URL || 'redis://localhost:6379',
        REDIS_PASSWORD: process.env.REDIS_PASSWORD || 'redis',
        POSTGRES_HOST: process.env.POSTGRES_HOST || 'localhost',
        POSTGRES_PORT: process.env.POSTGRES_PORT || 5432,
        POSTGRES_USER: process.env.POSTGRES_USER || 'postgres',
        POSTGRES_PASSWORD: process.env.POSTGRES_PASSWORD || 'password',
        POSTGRES_DB: process.env.POSTGRES_DB || 'postgres',
        // File paths (relative to Prism cwd: ./packages/prism)
        PRISM_SEED_XLS_DIR: '../../seed_xls',
        PRISM_CSV_OUTPUT_DIR: '../../seed_csv',
        // Service connections
        ARCHIVIST_URL: 'http://localhost:3000',
        ARCHIVIST_HOST: 'localhost',
        ARCHIVIST_PORT: 3000,
        // Setup's admin is made by Shutter, on loopback (#1382)
        SHUTTER_HOST: 'localhost',
        SHUTTER_PORT: 3004
      }
    },

    // ===========================================
    // Portal - API Gateway
    // ===========================================
    {
      name: 'portal',
      script: 'dist/main.js',
      cwd: './packages/portal',
      instances: 1,
      autorestart: true,
      watch: false,
      merge_logs: true,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: 2204,
        // Service discovery - all services on localhost
        ARCHIVIST_HOST: 'localhost',
        ARCHIVIST_PORT: 3000,
        CLARITY_HOST: 'localhost',
        CLARITY_PORT: 3001,
        APERTURE_HOST: 'localhost',
        APERTURE_PORT: 3003,
        SHUTTER_HOST: 'localhost',
        SHUTTER_PORT: 3004,
        PRISM_HOST: 'localhost',
        PRISM_PORT: 3005,
        NOUS_HOST: 'localhost',
        NOUS_PORT: 3006
      }
    },

    // ===========================================
    // NOUS - AI/ML Service (Python)
    // ===========================================
    {
      name: 'nous',
      script: 'main.py',
      // On the droplets the deploy exports NOUS_PYTHON (its persistent venv,
      // #1093); the system python3 lacks NOUS's packages.
      interpreter: process.env.NOUS_PYTHON || 'python3',
      cwd: './packages_py/nous',
      instances: 1,
      autorestart: true,
      watch: false,
      merge_logs: true,
      max_memory_restart: '1G',
      env: {
        PORT: 3006,
        PYTHONUNBUFFERED: '1',
        // Service connections
        CLARITY_HOST: 'localhost',
        CLARITY_PORT: 3001,
        APERTURE_HOST: 'localhost',
        APERTURE_PORT: 3003,
        ARCHIVIST_HOST: 'localhost',
        ARCHIVIST_PORT: 3000,
        // API Keys (from environment)
        OPENAI_API_KEY: process.env.OPENAI_API_KEY || '',
        ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || '',
        GROQ_API_KEY: process.env.GROQ_API_KEY || '',
        // Embeddings (#962). Unset = NOUS's defaults (the #961 choice: openai
        // text-embedding-3-large @1536); changing the model or dimension means
        // re-embedding every stored vector.
        EMBED_PROVIDER: process.env.EMBED_PROVIDER || '',
        EMBED_MODEL: process.env.EMBED_MODEL || '',
        EMBED_DIMENSIONS: process.env.EMBED_DIMENSIONS || '',
        // Resolve's judge (#1309). Unset = NOUS's defaults (TypeSafe's Jev,
        // jev-1.13.0, cut-off 0.75; not calibrated: #1310 measured it on 2012,
        // and it is not measured on the Gellish 2020 library, #23, #49).
        TYPESAFE_API_KEY: process.env.TYPESAFE_API_KEY || '',
        JUDGE_PROVIDER: process.env.JUDGE_PROVIDER || '',
        JUDGE_MODEL: process.env.JUDGE_MODEL || '',
        JUDGE_CUTOFF: process.env.JUDGE_CUTOFF || '',
        JUDGE_CALIBRATED: process.env.JUDGE_CALIBRATED || ''
      }
    },

    // Viewfinder frontend is served directly by nginx from
    // packages/viewfinder/dist/ (no PM2 process needed).
  ]
};
