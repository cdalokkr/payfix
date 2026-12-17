-- Add configurable employee joining_date to profiles
ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS joining_date DATE;
