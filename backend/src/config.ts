export interface Config {
  databaseUrl: string;
  communityAliasSecret: string;
  supabaseUrl: string;
  supabaseSecretKey?: string;
  appOrigin: string;
  allowedOrigins: readonly string[];
  host: string;
  port: number;
  trustProxy: boolean;
  enableSwagger: boolean;
  httpsOnly: boolean;
  dbPoolMax: number;
}

export class ConfigError extends Error {}

function positiveInteger(value: string | undefined, fallback: number, maximum: number, name: string): number {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > maximum) {
    throw new ConfigError(`Cấu hình ${name} không hợp lệ.`);
  }
  return Number(value);
}

function flag(value: string | undefined, fallback: boolean, name: string): boolean {
  if (value === undefined) return fallback;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new ConfigError(`Cấu hình ${name} phải là true hoặc false.`);
}

function parseUrl(value: string | undefined, name: string): URL {
  try {
    return new URL(value ?? "");
  } catch {
    throw new ConfigError(`Cấu hình ${name} không hợp lệ.`);
  }
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === "production";
  const databaseUrl = env.DATABASE_URL ?? "";
  const database = parseUrl(databaseUrl, "DATABASE_URL");
  if (!(["postgres:", "postgresql:"].includes(database.protocol) && database.hostname && database.pathname.length > 1)) {
    throw new ConfigError("DATABASE_URL phải trỏ đến một cơ sở dữ liệu PostgreSQL.");
  }

  const communityAliasSecret = env.COMMUNITY_ALIAS_SECRET?.trim() ?? "";
  if (communityAliasSecret.length < 32) throw new ConfigError("COMMUNITY_ALIAS_SECRET cần ít nhất 32 ký tự.");

  const supabase = parseUrl(env.SUPABASE_URL, "SUPABASE_URL");
  const localSupabaseHttp = !production && ["localhost", "127.0.0.1"].includes(supabase.hostname);
  if (!supabase.hostname || supabase.pathname !== "/" || supabase.search || supabase.hash
    || supabase.username || supabase.password
    || (supabase.protocol !== "https:" && !(supabase.protocol === "http:" && localSupabaseHttp))) {
    throw new ConfigError("Cấu hình SUPABASE_URL phải là origin HTTPS hợp lệ.");
  }

  function readOrigin(value: string | undefined, name: string) {
    const url = parseUrl(value, name);
    if (!(["http:", "https:"].includes(url.protocol) && url.pathname === "/"
      && !url.hostname.includes("*") && !url.username && !url.password && !url.search && !url.hash)) {
      throw new ConfigError(`Cấu hình ${name} phải là origin HTTP hoặc HTTPS của ứng dụng.`);
    }
    return url;
  }

  const origin = readOrigin(env.APP_ORIGIN, "APP_ORIGIN");
  const additional = env.APP_ADDITIONAL_ORIGINS?.trim();
  const origins = [origin, ...(additional
    ? additional.split(",").map(value => readOrigin(value.trim(), "APP_ADDITIONAL_ORIGINS"))
    : [])];
  const httpsOnly = flag(env.HTTPS_ONLY, production || origin.protocol === "https:", "HTTPS_ONLY");
  for (const candidate of origins) {
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(candidate.hostname);
    if (production && !local && (candidate.protocol !== "https:" || !httpsOnly)) {
      throw new ConfigError("Mọi origin công khai cần HTTPS và HTTPS_ONLY=true.");
    }
  }

  return {
    databaseUrl,
    communityAliasSecret,
    supabaseUrl: supabase.origin,
    supabaseSecretKey: env.SUPABASE_SECRET_KEY?.trim() || undefined,
    appOrigin: origin.origin,
    allowedOrigins: [...new Set(origins.map(candidate => candidate.origin))],
    host: env.HOST ?? "127.0.0.1",
    port: positiveInteger(env.PORT, 3000, 65_535, "PORT"),
    trustProxy: flag(env.TRUST_PROXY, false, "TRUST_PROXY"),
    enableSwagger: flag(env.ENABLE_SWAGGER, !production, "ENABLE_SWAGGER"),
    httpsOnly,
    dbPoolMax: positiveInteger(env.DB_POOL_MAX, 10, 50, "DB_POOL_MAX"),
  };
}
