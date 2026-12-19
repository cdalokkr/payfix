-- Add configurable joining_date column to profiles across all tenant schemas.

DO $$
DECLARE
    v_schema text;
BEGIN
    FOR v_schema IN
        SELECT schema_name
        FROM information_schema.schemata
        WHERE schema_name ~ '^tenant_[a-z0-9_]+$'
        ORDER BY schema_name
    LOOP
        EXECUTE format('
            ALTER TABLE IF EXISTS %I.profiles
                ADD COLUMN IF NOT EXISTS joining_date date;
        ', v_schema);
    END LOOP;
END;
$$;
