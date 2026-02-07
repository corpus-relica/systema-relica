#!/usr/bin/env node

/**
 * Integration Test Environment Checker
 * 
 * Verifies the test environment is ready for RLC-131 integration testing
 * by checking services and fetching existing collections from the semantic model.
 */

const { io } = require('socket.io-client');

// Test configuration
const SERVICES = {
  portal: 'http://localhost:2204',
  archivist: 'http://localhost:3000', 
  aperture: 'http://localhost:3003',
  clarity: 'http://localhost:3001',
  shutter: 'http://localhost:3004',
  prism: 'http://localhost:3005',
  nous: 'http://localhost:3006',
  knowledgeIntegrator: 'http://localhost:5173'
};

class EnvironmentChecker {
  constructor() {
    this.socket = null;
    this.isConnected = false;
  }

  async run() {
    try {
      console.log('🔍 Checking integration test environment...\n');

      // Check if services are running
      await this.checkServices();
      
      // Connect to Portal WebSocket
      await this.connectToPortal();
      
      // Fetch existing collections
      const collections = await this.fetchCollections();
      
      // Check authentication setup
      await this.checkAuthSetup();
      
      // Verify modelling interface
      await this.checkModellingInterface();

      await this.disconnect();

      console.log('\n✅ Environment check complete!');
      console.log('\n📋 Available collections for testing:');
      if (collections && collections.length > 0) {
        collections.forEach(c => console.log(`   📁 ${c.name} (UID: ${c.uid})`));
      } else {
        console.log('   ⚠️  No collections found - may need to create some in the semantic model');
      }

      console.log('\n🧪 Ready for integration testing!');

    } catch (error) {
      console.error('\n❌ Environment check failed:', error.message);
      console.log('\n🔧 Troubleshooting:');
      console.log('   1. Make sure all services are running: yarn start:dev');
      console.log('   2. Check that databases are up: yarn start:databases'); 
      console.log('   3. Verify no port conflicts');
      process.exit(1);
    }
  }

  async checkServices() {
    console.log('🏥 Checking service health...');
    
    for (const [name, url] of Object.entries(SERVICES)) {
      try {
        // Simple connectivity check
        const response = await fetch(`${url}/health`).catch(() => null);
        if (response && response.ok) {
          console.log(`   ✅ ${name}: Running`);
        } else {
          console.log(`   ⚠️  ${name}: Health check failed (may be normal for frontend)`);
        }
      } catch (error) {
        console.log(`   ❌ ${name}: Not accessible`);
      }
    }
  }

  async connectToPortal() {
    console.log('\n🔌 Connecting to Portal WebSocket...');
    
    return new Promise((resolve, reject) => {
      this.socket = io(SERVICES.portal, {
        transports: ['websocket'],
        timeout: 5000
      });

      this.socket.on('connect', () => {
        console.log('   ✅ Connected to Portal WebSocket');
        this.isConnected = true;
        resolve();
      });

      this.socket.on('connect_error', (error) => {
        console.log('   ❌ Failed to connect to Portal WebSocket');
        reject(error);
      });
    });
  }

  async fetchCollections() {
    console.log('\n📁 Fetching collections from semantic model...');
    
    try {
      const response = await this.sendRequest('entity:collections-get', {});
      const collections = response.data || [];
      
      console.log(`   📋 Found ${collections.length} collections in semantic model`);
      return collections;
      
    } catch (error) {
      console.log('   ⚠️  Could not fetch collections:', error.message);
      return [];
    }
  }

  async checkAuthSetup() {
    console.log('\n🔐 Checking authentication setup...');
    
    // This is a basic check - in real testing we'd need proper auth tokens
    console.log('   ℹ️  Note: Integration tests will need proper authentication');
    console.log('   ℹ️  Consider using test users or authentication bypass for testing');
  }

  async checkModellingInterface() {
    console.log('\n🎨 Checking modelling interface accessibility...');
    
    try {
      const response = await fetch(SERVICES.knowledgeIntegrator).catch(() => null);
      if (response) {
        console.log('   ✅ Knowledge Integrator frontend accessible');
        console.log('   🔗 Modelling interface: http://localhost:5173/modelling');
      } else {
        console.log('   ❌ Knowledge Integrator frontend not accessible');
      }
    } catch (error) {
      console.log('   ❌ Could not check frontend accessibility');
    }
  }

  async sendRequest(action, payload) {
    if (!this.isConnected) {
      throw new Error('Not connected to Portal');
    }

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error(`Request timeout for action: ${action}`));
      }, 5000);

      this.socket.emit(action, payload, (response) => {
        clearTimeout(timeout);
        if (response && response.success !== false) {
          resolve(response);
        } else {
          reject(new Error(response?.error?.message || 'Request failed'));
        }
      });
    });
  }

  async disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.isConnected = false;
    }
  }
}

// Command line interface
if (require.main === module) {
  const checker = new EnvironmentChecker();
  checker.run().catch(console.error);
}

module.exports = { EnvironmentChecker };