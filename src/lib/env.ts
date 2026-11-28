import { z } from "zod";

// Public values (safe in the browser bundle).
const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
});

// Server-only secrets. Never import this from a Client Component.
const serverSchema = z.object({
  SUPABASE_SECRET_KEY: z.string().min(20),
  RATE_LIMIT_SECRET: z.string().min(32, "Use at least 32 random characters"),
});

export function publicEnv() {
  return publicSchema.parse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
}

export function serverEnv() {
  return serverSchema.parse({
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
    RATE_LIMIT_SECRET: process.env.RATE_LIMIT_SECRET,
  });
}
