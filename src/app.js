const express = require('express');
const bodyParser = require('body-parser');
const path = require('path');
const swaggerUi = require('swagger-ui-express');
const dotenv = require('dotenv');
dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../.env.local'), override: true });

let clerkMiddleware = null;
try {
  ({ clerkMiddleware } = require('@clerk/express'));
} catch (_) {
  clerkMiddleware = null;
}

const app = express();
const openApiSpec = require('../contracts/openapi.json');

app.use(bodyParser.json({ limit: '10mb' }));
app.use(bodyParser.urlencoded({ extended: true }));

app.use((req, res, next) => {
  req.id = req.headers['x-request-id'] || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  res.setHeader('x-request-id', req.id);
  next();
});

app.use((req, res, next) => {
  const allowedOrigin = process.env.CORS_ORIGIN || 'http://localhost:5173';
  const origin = req.headers.origin;
  if (!origin || origin === allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', origin || allowedOrigin);
  }
  res.setHeader('Access-Control-Allow-Methods', process.env.CORS_METHODS || 'GET,POST,PUT,DELETE,PATCH,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', process.env.CORS_HEADERS || 'Content-Type,Authorization,x-user-id,x-family-id,x-request-id');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const hasClerkKeys = !!(process.env.CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY);
if (typeof clerkMiddleware === 'function' && hasClerkKeys) {
  app.use(clerkMiddleware());
}

app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), service: 'medical-hub-backend' });
});

app.get('/openapi.json', (req, res) => {
  res.json(openApiSpec);
});

app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec, {
  explorer: true,
  customSiteTitle: 'Medical Hub API Docs',
  swaggerOptions: {
    persistAuthorization: true,
    displayRequestDuration: true,
  },
}));

app.use('/v1/patients', require('./routes/patientRoutes'));
app.use('/v1/families', require('./routes/familyRoutes'));
app.use('/v1/encounters', require('./routes/encounterRoutes'));
app.use('/v1/taxonomy', require('./routes/taxonomyRoutes'));
app.use('/v1/providers', require('./routes/providerRoutes'));
app.use('/v1/cases', require('./routes/caseRoutes'));
app.use('/v1/clinical-records', require('./routes/clinicalRecordRoutes'));

app.use('/v1/medication-schedules', require('./routes/medicationScheduleRoutes'));
app.use('/v1/insurance', require('./routes/insuranceRoutes'));
app.use('/v1/fhir', require('./routes/fhirRoutes'));
app.use('/v1/patients', require('./routes/timelineRoutes'));
app.use('/v1/search', require('./routes/searchRoutes'));
app.use('/v1/me', require('./routes/meRoutes'));
// Internal, service-token-only route for human-approved AI proposals. It is mounted
// before the catch-all and is not part of the public browser API surface.
app.use('/internal/v1/ai-approvals', require('./routes/aiApprovalRoutes'));

app.use((req, res) => res.status(404).json({ error: { code: 'not_found', message: 'Not found' } }));

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error('Error:', err && err.message ? err.message : err);
  const status = err.status || 500;
  res.status(status).json({ error: { code: err.code || 'internal_error', message: status === 500 ? 'Internal server error' : err.message } });
});

module.exports = app;
