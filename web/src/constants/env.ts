const env = {
  apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000",
} as const;

export function validateEnv() {
  if (!process.env.NEXT_PUBLIC_API_URL) {
    console.warn("NEXT_PUBLIC_API_URL is not set, using default");
  }
}

export default env;
