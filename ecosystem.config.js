require('dotenv').config({ path: '.env.stage' });
require('dotenv').config({ path: '.env.local' });

module.exports = {
  apps: [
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
        REDIS_URL: process.env.REDIS_URL || 'redis://localhost:6379',
        REDIS_PASSWORD: process.env.REDIS_PASSWORD || 'redis',
        POSTGRES_HOST: process.env.POSTGRES_HOST || 'localhost',
        POSTGRES_PORT: process.env.POSTGRES_PORT || 5432,
        POSTGRES_USER: process.env.POSTGRES_USER || 'postgres',
        POSTGRES_PASSWORD: process.env.POSTGRES_PASSWORD || 'password',
        POSTGRES_DB: process.env.POSTGRES_DB || 'postgres',
        NOUS_HOST: '127.0.0.1',
        NOUS_PORT: 3006
      }
    },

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
        ARCHIVIST_HOST: '127.0.0.1',
        ARCHIVIST_PORT: 3000
      }
    },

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
        DB_HOST: process.env.POSTGRES_HOST || 'localhost',
        DB_PORT: process.env.POSTGRES_PORT || 5432,
        DB_USERNAME: process.env.POSTGRES_USER || 'postgres',
        DB_PASSWORD: process.env.POSTGRES_PASSWORD || 'password',
        DB_DATABASE: process.env.POSTGRES_DB || 'postgres',
        ARCHIVIST_HOST: '127.0.0.1',
        ARCHIVIST_PORT: 3000
      }
    },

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
        POSTGRES_HOST: process.env.POSTGRES_HOST || 'localhost',
        POSTGRES_PORT: process.env.POSTGRES_PORT || 5432,
        POSTGRES_USER: process.env.POSTGRES_USER || 'postgres',
        POSTGRES_PASSWORD: process.env.POSTGRES_PASSWORD || 'password',
        POSTGRES_DB: process.env.POSTGRES_DB || 'postgres',
        JWT_SECRET: process.env.JWT_SECRET || 'development-secret-change-in-production'
      }
    },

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
        REDIS_URL: process.env.REDIS_URL || 'redis://localhost:6379',
        REDIS_PASSWORD: process.env.REDIS_PASSWORD || 'redis',
        POSTGRES_HOST: process.env.POSTGRES_HOST || 'localhost',
        POSTGRES_PORT: process.env.POSTGRES_PORT || 5432,
        POSTGRES_USER: process.env.POSTGRES_USER || 'postgres',
        POSTGRES_PASSWORD: process.env.POSTGRES_PASSWORD || 'password',
        POSTGRES_DB: process.env.POSTGRES_DB || 'postgres',
        PRISM_SEED_XLS_DIR: '../../seed_xls',
        PRISM_CSV_OUTPUT_DIR: '../../seed_csv',
        ARCHIVIST_URL: 'http://127.0.0.1:3000',
        ARCHIVIST_HOST: '127.0.0.1',
        ARCHIVIST_PORT: 3000,
        SHUTTER_HOST: '127.0.0.1',
        SHUTTER_PORT: 3004
      }
    },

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
        ARCHIVIST_HOST: '127.0.0.1',
        ARCHIVIST_PORT: 3000,
        CLARITY_HOST: '127.0.0.1',
        CLARITY_PORT: 3001,
        APERTURE_HOST: '127.0.0.1',
        APERTURE_PORT: 3003,
        SHUTTER_HOST: '127.0.0.1',
        SHUTTER_PORT: 3004,
        PRISM_HOST: '127.0.0.1',
        PRISM_PORT: 3005,
        NOUS_HOST: '127.0.0.1',
        NOUS_PORT: 3006
      }
    },

    {
      name: 'nous',
      script: 'main.py',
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
        CLARITY_HOST: '127.0.0.1',
        CLARITY_PORT: 3001,
        APERTURE_HOST: '127.0.0.1',
        APERTURE_PORT: 3003,
        ARCHIVIST_HOST: '127.0.0.1',
        ARCHIVIST_PORT: 3000,
        OPENAI_API_KEY: process.env.OPENAI_API_KEY || '',
        ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || '',
        GROQ_API_KEY: process.env.GROQ_API_KEY || '',
        EMBED_PROVIDER: process.env.EMBED_PROVIDER || '',
        EMBED_MODEL: process.env.EMBED_MODEL || '',
        EMBED_DIMENSIONS: process.env.EMBED_DIMENSIONS || '',
        TYPESAFE_API_KEY: process.env.TYPESAFE_API_KEY || '',
        JUDGE_PROVIDER: process.env.JUDGE_PROVIDER || '',
        JUDGE_MODEL: process.env.JUDGE_MODEL || '',
        JUDGE_CUTOFF: process.env.JUDGE_CUTOFF || '',
        JUDGE_CALIBRATED: process.env.JUDGE_CALIBRATED || ''
      }
    },

  ]
};
