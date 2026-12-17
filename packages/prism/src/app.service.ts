import { Injectable } from "@nestjs/common";

@Injectable()
export class AppService {
  getInfo() {
    return {
      service: "prism",
      version: "0.0.1",
      description:
        "System initialization, monitoring, and batch operations service",
      // The HTTP routes Prism serves; setup and export are WebSocket actions.
      endpoints: {
        status: "/status",
        health: "/health",
        batchStatus: "/batch/status",
        websocket: "ws://localhost:3005",
      },
    };
  }

  getStatus() {
    return {
      status: "operational",
      timestamp: new Date().toISOString(),
    };
  }
}
