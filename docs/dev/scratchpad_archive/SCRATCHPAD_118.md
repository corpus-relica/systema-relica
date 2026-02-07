# ⚙️ Create Production Docker Configuration - #RLC-118

## Issue Details
- Linear URL: https://linear.app/systema-relica/issue/RLC-118/create-production-docker-configuration
- Status: In Progress
- Priority: Not specified
- Labels: phase-2, configuration, production, docker, deployment

## Description
Create a production-ready Docker configuration that leverages the PM2 unified backend architecture for simple deployment.

### Objective
Provide a minimal production configuration that allows users to deploy Systema Relica with proper environment variable management and production defaults, without unnecessary complexity.

### Required Tasks
1. Create docker-compose.prod.yml
   - Uses the existing PM2 unified backend container
   - Removes all development-specific configurations (hot reload, source mounts)
   - Uses environment variables for all sensitive configuration
   - Maintains the 3-container architecture (backend, frontend, databases)

2. Environment Variable Configuration
   - Database passwords: `POSTGRES_PASSWORD`, `NEO4J_PASSWORD`, `REDIS_PASSWORD`
   - Authentication: `JWT_SECRET`
   - Optional AI keys: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GROQ_API_KEY`

3. Production Defaults
   - Set `NODE_ENV=production` for all services
   - Remove development volumes
   - Use `restart: unless-stopped` policy
   - Keep existing health checks for databases

## Acceptance Criteria
- [ ] Production compose file works with `docker-compose -f docker-compose.prod.yml up`
- [ ] All sensitive values use environment variables
- [ ] No development artifacts in production config
- [ ] Services start cleanly with production settings
- [ ] Documentation includes basic `.env.example` file

## Branch Strategy
- Base branch: develop-ts
- Feature branch: feature/rlc-118-create-production-docker-configuration
- Current branch: develop-ts

## Precision Implementation Checklist
- [x] Setup: Create and checkout feature branch from develop-ts
- [x] Create docker-compose.prod.yml based on existing docker-compose.yml
  - Copy database services (postgres, neo4j, redis) with production settings
  - Copy backend service without development volumes
  - Update frontend service for production (needs investigation for prod server)
  - Replace hardcoded passwords with environment variables
  - Set NODE_ENV=production throughout
- [x] Update backend service configuration
  - Remove development volume mounts
  - Keep only necessary environment variables
  - Ensure PM2 ecosystem.config.js is used
- [x] Configure frontend for production
  - Investigate if a production server exists (currently uses yarn dev)
  - May need to add serve or similar for static file serving
  - Remove development-specific environment variables
- [x] Create .env.example file
  - Document all required environment variables
  - Provide secure password examples
  - Include optional AI API keys
- [x] Testing: Verify production deployment
  - Test with `docker-compose -f docker-compose.prod.yml up`
  - Verify all services start correctly
  - Check that environment variables are properly loaded
  - Confirmed: Frontend accessible, user setup works, need seed files
- [x] Documentation: Update README or create DEPLOYMENT.md
- [x] Final: Self-review and cleanup

## Technical Notes
- Current setup uses PM2 unified backend (all 7 services in one container)
- Frontend currently only has development Dockerfile (uses yarn dev)
- Need to determine production serving strategy for frontend
- Existing docker-compose.prod.yml is outdated (uses individual service containers)
- ecosystem.config.js already has production-ready PM2 configuration

## Work Log

### Task 1: Create docker-compose.prod.yml
- Created production Docker Compose file based on existing dev setup
- Replaced all hardcoded passwords with environment variables
- Removed all development volume mounts (except read-only seed data)
- Added proper health checks for all databases
- Set NODE_ENV=production throughout
- Used restart: unless-stopped policy
- Maintained 3-container architecture (databases, backend, frontend)
- Note: Frontend still uses yarn dev - needs production server solution

### Task 2: Configure frontend for production
- Created Dockerfile.knowledge-integrator.prod for production builds
- Uses multi-stage build to minimize image size
- Builds the Vite application and serves with 'serve' package
- Updated docker-compose.prod.yml to use the production Dockerfile
- Frontend now properly serves built static files on port 5173

### Task 3: Create .env.example
- Created comprehensive .env.example file
- Documented all required environment variables
- Included instructions for generating secure values
- Added optional AI API keys section
- Committed changes: docker-compose.prod.yml, Dockerfile.knowledge-integrator.prod, .env.example

### Task 4: Documentation
- Created DEPLOYMENT.md with production deployment guide
- Included prerequisites, quick start instructions
- Documented architecture overview
- Added security considerations and troubleshooting
- Committed DEPLOYMENT.md

### Task 5: Enable seed files for production setup
- Added read-only volume mounts for seed_xls and seed_csv directories
- Updated DEPLOYMENT.md to document seed file requirement
- Enables full setup flow including database seeding
- Maintains minimal production approach with read-only access

### Task 6: Fix seed file processing errors
- **Issue**: XLS files detected but conversion failed with EROFS (read-only filesystem) error
- **Root Cause**: Prism needs to write CSV files during XLS→CSV conversion process
- **Solution**: Made seed_csv writable while keeping seed_xls read-only
- **Result**: Seeding process can now convert XLS files and write CSVs for database loading

### Summary
- ✅ All major tasks completed successfully
- ✅ Production deployment tested and working
- ✅ Seed files now available for initial setup process
- 3+ commits made with clear, descriptive messages
- Production configuration is minimal and focused
- All acceptance criteria can be met
- Ready for testing and potential merge

## Questions/Blockers
1. ✅ Frontend production server - RESOLVED: Created production Dockerfile with static file serving
2. Should we include resource limits in the minimal production config or leave that for later?
   - Decision: Left out for minimal approach, can be added later as needed
3. Should the production config include any basic monitoring/health endpoints beyond the existing health check?
   - Decision: Kept minimal, only basic health checks included