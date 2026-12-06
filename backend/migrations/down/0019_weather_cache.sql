BEGIN;

DROP TABLE weather_provider_backoff;
DROP TABLE weather_cache;
DELETE FROM schema_migrations WHERE name = '0019_weather_cache.sql';

COMMIT;
