CREATE TABLE weather_cache (
  region text NOT NULL CHECK (region IN ('hanoi', 'danang', 'hcm')),
  provider text NOT NULL CHECK (provider IN ('open-meteo', 'met-no')),
  temperature double precision NOT NULL,
  rain double precision NOT NULL CHECK (rain >= 0),
  fresh_until timestamptz NOT NULL,
  last_modified text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (region, provider)
);

CREATE TABLE weather_provider_backoff (
  provider text PRIMARY KEY CHECK (provider IN ('open-meteo', 'met-no')),
  blocked_until timestamptz NOT NULL
);
