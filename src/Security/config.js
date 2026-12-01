import dotenv from "dotenv";
dotenv.config();

export function requiredSecret(name) {
  const value = process.env[name];
  if (
    !value ||
    Buffer.byteLength(value) < 32 ||
    /^(?:changeme|replace[_-]?me|your[_-])|alma_jwt_.*_2026/i.test(value)
  ) {
    throw new Error(
      `${name} must be configured with at least 32 bytes of random secret material.`,
    );
  }
  return value;
}

export function corsOrigins() {
  return (process.env.CORS_ORIGINS || "http://localhost:3000,http://127.0.0.1:3000")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean);
}

export function validateSecurityConfig() {
  const access = requiredSecret("JWT_SECRET");
  const refresh = requiredSecret("JWT_REFRESH_SECRET");
  if (access === refresh)
    throw new Error("Access and refresh signing keys must be different.");
  if (process.env.NODE_ENV === "production") {
    const origins = corsOrigins();
    const isHttpsOrigin = value => {
      try {
        const url = new URL(value);
        return url.protocol === "https:" && url.origin === value;
      } catch { return false; }
    };
    if (
      !origins.length ||
      origins.some(value => !isHttpsOrigin(value))
    )
      throw new Error("Production requires explicit HTTPS CORS_ORIGINS.");
  }
}
