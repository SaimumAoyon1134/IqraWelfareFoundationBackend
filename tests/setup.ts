// Runs before every test file: deterministic, secret-free configuration for tests.
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/iqra_welfare_test";
process.env.FRONTEND_URL = "http://localhost:5173";
process.env.RATE_LIMIT_MAX = "1000";
process.env.FIREBASE_PROJECT_ID = "demo-iqra-test";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099"; // satisfies validation; tests mock the identity provider
process.env.ENFORCE_MFA = "false";
process.env.API_PUBLIC_URL = "http://localhost:5000";
process.env.CLOUDINARY_CLOUD_NAME = "demo-cloud";
process.env.CLOUDINARY_API_KEY = "test-key";
process.env.CLOUDINARY_API_SECRET = "test-secret";
