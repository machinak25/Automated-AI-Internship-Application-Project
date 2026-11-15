import { createResumeHandler } from "./handler.ts";
import { requireLunaModel, REQUIRED_OPENAI_MODEL } from "../_shared/openai-model.ts";

// Fail closed: if OPENAI_MODEL is configured as anything other than gpt-6-luna, refuse to start.
requireLunaModel(Deno.env.get("OPENAI_MODEL") ?? REQUIRED_OPENAI_MODEL);

Deno.serve(createResumeHandler({
  url: Deno.env.get("SUPABASE_URL") ?? "",
  anonKey: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  aiKey: Deno.env.get("OPENAI_API_KEY") ?? "",
  origins: (Deno.env.get("RESUME_ALLOWED_ORIGINS") ?? "https://applyra-8a15d.web.app,https://applyra-8a15d.firebaseapp.com").split(",").map(s => s.trim()).filter(Boolean),
  enabled: Deno.env.get("RESUME_PARSING_ENABLED") === "true",
}));
