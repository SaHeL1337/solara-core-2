-- Freeze the appearance shown by the former map renderer, once per planet.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PlanetType') THEN
    CREATE TYPE "PlanetType" AS ENUM ('OCEAN', 'VOLCANIC', 'ICE', 'RINGED', 'VERDANT', 'BANDED');
  END IF;
  ALTER TABLE "Planet" ADD COLUMN IF NOT EXISTS "planetType" "PlanetType";
  UPDATE "Planet" p
  SET "planetType" = CASE WHEN p."ownerId" <> 'SYSTEM' THEN 'BANDED'::"PlanetType"
    ELSE (ARRAY['OCEAN','VOLCANIC','ICE','RINGED','VERDANT']::"PlanetType"[])[
      1 + floor((sin(o.x * 12.9898::float8 + o.y * 78.233::float8) + 1) * 43758.5453)::int % 5
    ] END
  FROM "SpaceObject" o
  WHERE o.id = p.id AND p."planetType" IS NULL;
  ALTER TABLE "Planet" ALTER COLUMN "planetType" SET DEFAULT 'BANDED',
                       ALTER COLUMN "planetType" SET NOT NULL;
END $$;
