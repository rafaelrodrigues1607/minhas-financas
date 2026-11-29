-- Nome e logo do app escolhidos em Configurações (aditivo, pode rodar mais de uma vez)
alter table public.user_profiles add column if not exists app_name text;
alter table public.user_profiles add column if not exists app_logo text; -- imagem 512x512 (PNG) em data URL; também vira o ícone do PWA (api/manifest.js)
