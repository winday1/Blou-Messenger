-- =============================================================================
-- BLOU — Migration: BLOU-XXXXXX format, permanence & uniqueness
-- Compatible with existing BLU-XXXX-XXXX IDs (e.g. Franck BLU-DVWS-7I6V)
-- =============================================================================

-- 1. Update check constraint to accept both new BLOU-6digits format and legacy BLU-XXXX-XXXX format
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_blou_id_format;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_blou_id_format
  CHECK (blou_id IS NULL OR blou_id ~ '^(BLOU-[0-9]{6}|BLOU-[A-Z0-9]{6}|BLU-[A-Z0-9]{4}-[A-Z0-9]{4})$');

-- 2. Ensure case-insensitive unique index exists on blou_id
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_blou_id_ci ON public.profiles (UPPER(blou_id));

-- 3. Update generator to produce 6-digit BLOU-XXXXXX IDs
CREATE OR REPLACE FUNCTION public.generate_unique_blou_id()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  candidate TEXT;
  num INT;
BEGIN
  LOOP
    num := floor(random() * (999999 - 100000 + 1) + 100000)::INT;
    candidate := 'BLOU-' || num::TEXT;
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.profiles WHERE UPPER(blou_id) = UPPER(candidate)
    );
  END LOOP;
  RETURN candidate;
END;
$$;

-- 4. Update trigger to sanitize leading '@', enforce permanence and auto-assign if missing
CREATE OR REPLACE FUNCTION public.enforce_profiles_blou_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.blou_id IS NULL OR btrim(NEW.blou_id) = '' THEN
      NEW.blou_id := public.generate_unique_blou_id();
    ELSE
      NEW.blou_id := UPPER(btrim(regexp_replace(NEW.blou_id, '^@+', '')));
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.blou_id IS NOT NULL AND NEW.blou_id IS DISTINCT FROM OLD.blou_id THEN
      -- Strip leading @ if provided, but if the underlying ID matches OLD, allow it
      IF UPPER(btrim(regexp_replace(COALESCE(NEW.blou_id, ''), '^@+', ''))) = UPPER(OLD.blou_id) THEN
        NEW.blou_id := OLD.blou_id;
      ELSE
        RAISE EXCEPTION 'blou_id is permanent and cannot be modified';
      END IF;
    END IF;
    IF OLD.blou_id IS NULL AND (NEW.blou_id IS NULL OR btrim(NEW.blou_id) = '') THEN
      NEW.blou_id := public.generate_unique_blou_id();
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_blou_id ON public.profiles;
CREATE TRIGGER trg_profiles_blou_id
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_profiles_blou_id();
