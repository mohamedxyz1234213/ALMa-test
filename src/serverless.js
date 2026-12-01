import { randomUUID } from 'node:crypto';
export function createServerlessHandler({
  createApplication = async () => {
    const { createApp } = await import('./app.js');
    return createApp();
  },
  connectDatabase = async () => {
    const { database_connect } = await import('./DB/db.connection.js');
    await database_connect();
  },
} = {}) {
  let ready;
  return async (req, res) => {
    try {
      // Concurrent cold-start requests wait for the same app and database initialization.
      if (!ready) {
        ready = Promise.resolve().then(async () => {
          const app = await createApplication();
          await connectDatabase();
          return app;
        }).catch(error => {
          ready = undefined;
          throw error;
        });
      }
      const app = await ready;
      return app(req, res);
    } catch (error) {
      const requestId = randomUUID();
      const configurationMessage = /^(JWT_SECRET |JWT_REFRESH_SECRET |Access and refresh signing keys |Production requires |MongoDB startup failed while )/.test(error.message || '')
        ? error.message : undefined;
      console.error('API initialization failed', { name: error.name, code: error.code, message: configurationMessage, requestId });
      res.setHeader('X-Request-ID', requestId);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.statusCode = 503;
      return res.end(JSON.stringify({
        success: false,
        error: 'The API could not start. Check the deployment environment and MongoDB connection.',
        code: 'API_UNAVAILABLE',
        request_id: requestId,
      }));
    }
  };
}

export default createServerlessHandler();
