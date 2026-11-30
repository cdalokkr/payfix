-- Add configurable leave allotment & reset cycle (Jan-Dec or Apr-Mar) to office_settings
-- and optional per-employee overrides to employee_settings across all tenant schemas.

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
            ALTER TABLE IF EXISTS %I.office_settings
                ADD COLUMN IF NOT EXISTS annual_paid_leaves numeric(5, 1) NOT NULL DEFAULT 18,
                ADD COLUMN IF NOT EXISTS leave_structure jsonb NOT NULL DEFAULT ''{"resetCycle":"calendar_year","types":{"Casual":6,"Sick":6,"Earned":6}}''::jsonb;
        ', v_schema);

        EXECUTE format('
            ALTER TABLE IF EXISTS %I.employee_settings
                ADD COLUMN IF NOT EXISTS annual_paid_leaves_override numeric(5, 1),
                ADD COLUMN IF NOT EXISTS leave_structure_override jsonb;
        ', v_schema);
    END LOOP;
END;
$$;
