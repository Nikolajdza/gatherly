-- Run in the Supabase SQL editor. Storage tables are not part of the Prisma schema.
-- The API also creates the private `vision-boards` bucket on first use.
insert into storage.buckets (id, name, public)
values
  ('avatars', 'avatars', true),
  ('covers', 'covers', true),
  ('galleries', 'galleries', true),
  ('attachments', 'attachments', false),
  ('vision-boards', 'vision-boards', false)
on conflict (id) do nothing;
