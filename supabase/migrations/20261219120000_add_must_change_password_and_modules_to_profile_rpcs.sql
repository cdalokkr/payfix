-- Include must_change_password (and allowed_modules for get_profile_from_schema)
-- in payfix_internal profile resolution RPCs so proxy.ts can strictly enforce
-- first-login password setup and employee module access without extra round-trips.
-- Preserves the hardened public -> payfix_internal wrapper architecture and ACLs.

CREATE OR REPLACE FUNCTION payfix_internal.find_profile_across_schemas(target_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog'
AS $function$
  DECLARE
    tenant_rec record;
    result jsonb;
  BEGIN
    -- Browser clients may resolve only their own profile. Server-side calls
    -- have no authenticated JWT role and retain their existing trusted path.
    IF auth.role() = 'authenticated' AND auth.uid() IS DISTINCT FROM target_user_id THEN
      RAISE EXCEPTION 'A user may only resolve their own profile'
        USING ERRCODE = '42501';
    END IF;

    FOR tenant_rec IN
      SELECT tenant_schema, slug
      FROM public.tenants
      WHERE tenant_schema IS NOT NULL
        AND status IN ('active', 'trial')
    LOOP
      BEGIN
        EXECUTE format(
          'SELECT jsonb_build_object(
             ''id'', p.id,
             ''email'', p.email,
             ''full_name'', p.full_name,
             ''role'', p.role,
             ''status'', p.status,
             ''designation_id'', p.designation_id,
             ''avatar_url'', p.avatar_url,
             ''first_name'', p.first_name,
             ''last_name'', p.last_name,
             ''mobile_no'', p.mobile_no,
             ''allowed_modules'', p.allowed_modules,
             ''must_change_password'', COALESCE(p.must_change_password, false),
             ''tenant_schema'', %L,
             ''tenant_slug'', %L,
             ''designation'', (
               SELECT jsonb_build_object(
                 ''id'', d.id,
                 ''name'', d.name,
                 ''description'', d.description,
                 ''role'', d.role
               )
               FROM %I.designations d
               WHERE d.id = p.designation_id
               LIMIT 1
             )
           )
           FROM %I.profiles p
           WHERE p.id = $1
           LIMIT 1',
          tenant_rec.tenant_schema,
          tenant_rec.slug,
          tenant_rec.tenant_schema,
          tenant_rec.tenant_schema
        ) USING target_user_id INTO result;

        IF result IS NOT NULL THEN
          RETURN result;
        END IF;
      EXCEPTION WHEN undefined_table THEN
        CONTINUE;
      END;
    END LOOP;

    RETURN NULL;
  END;
$function$;

CREATE OR REPLACE FUNCTION payfix_internal.get_profile_from_schema(schema_name text, user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog'
AS $function$
  DECLARE
    result jsonb;
  BEGIN
    IF auth.role() = 'authenticated' AND auth.uid() IS DISTINCT FROM user_id THEN
      RAISE EXCEPTION 'A user may only resolve their own profile'
        USING ERRCODE = '42501';
    END IF;

    IF schema_name <> 'public'
       AND NOT EXISTS (
         SELECT 1
         FROM public.tenants
         WHERE tenant_schema = schema_name
           AND status IN ('active', 'trial')
       ) THEN
      RAISE EXCEPTION 'Unknown or inactive tenant schema'
        USING ERRCODE = '22023';
    END IF;

    EXECUTE format(
      'SELECT jsonb_build_object(
         ''id'', p.id,
         ''email'', p.email,
         ''full_name'', p.full_name,
         ''role'', p.role,
         ''status'', p.status,
         ''designation_id'', p.designation_id,
         ''allowed_modules'', p.allowed_modules,
         ''must_change_password'', COALESCE(p.must_change_password, false),
         ''designation'', (
           SELECT jsonb_build_object(
             ''id'', d.id,
             ''name'', d.name,
             ''description'', d.description,
             ''role'', d.role
           )
           FROM %I.designations d
           WHERE d.id = p.designation_id
           LIMIT 1
         )
       )
       FROM %I.profiles p
       WHERE p.id = $1
       LIMIT 1',
      schema_name,
      schema_name
    ) USING user_id INTO result;

    RETURN result;
  EXCEPTION
    WHEN undefined_table THEN
      RETURN NULL;
  END;
$function$;

REVOKE EXECUTE ON FUNCTION payfix_internal.find_profile_across_schemas(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION payfix_internal.get_profile_from_schema(text, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION payfix_internal.find_profile_across_schemas(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION payfix_internal.get_profile_from_schema(text, uuid) TO authenticated, service_role;
