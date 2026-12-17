/**
 * PM2 config for the appliance container (#1409).
 *
 * The droplets' ecosystem.config.js, unchanged, plus nginx as one more app.
 * Logs go to the container's stdout (`docker compose logs`), never to files:
 * a container lives for months and nothing would rotate them.
 *
 * Settings come from the container's environment (compose `env_file`):
 * ecosystem.config.js reads process.env when it is evaluated, and pm2
 * passes the rest of the environment on to every app.
 */

const base = require('./ecosystem.config.js');

const toStdout = (app) => ({
  ...app,
  out_file: '/dev/null',
  error_file: '/dev/null',
});

module.exports = {
  apps: [
    ...base.apps.map(toStdout),
    toStdout({
      name: 'nginx',
      script: 'nginx',
      args: ['-g', 'daemon off;'],
      interpreter: 'none',
      autorestart: true,
      merge_logs: true,
    }),
  ],
};
