import { createResumeHandler } from "./handler.ts";

Deno.serve(createResumeHandler({
  url: Deno.env.get("SUPABASE_URL") ?? "",
  anonKey: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  aiKey: Deno.env.get("OPENAI_API_KEY") ?? "",
  origins: (Deno.env.get("RESUME_ALLOWED_ORIGINS") ?? "https://applyra-8a15d.web.app,https://applyra-8a15d.firebaseapp.com").split(",").map(s => s.trim()).filter(Boolean),
  enabled: Deno.env.get("RESUME_PARSING_ENABLED") === "true",
}));
