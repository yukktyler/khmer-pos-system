-- Admin-managed POS discount percentage presets.
-- Each Admin business stores its own list; existing rows start with no presets.
alter table public.admin_pos_settings
  add column if not exists discount_presets jsonb not null default '[]'::jsonb;

alter table public.admin_pos_settings
  drop constraint if exists admin_pos_settings_discount_presets_check;

alter table public.admin_pos_settings
  add constraint admin_pos_settings_discount_presets_check
  check (
    jsonb_typeof(discount_presets) = 'array'
    and jsonb_array_length(discount_presets) <= 20
  );

comment on column public.admin_pos_settings.discount_presets is
  'Admin-managed percentage presets offered in POS discount selector; values are validated by the application to be unique numbers between 0 and 100.';
