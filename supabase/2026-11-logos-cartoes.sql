-- FinançasPro — logo e cor de cada cartão
-- Só acrescenta campos. Pode rodar mais de uma vez.
alter table credit_cards add column if not exists logo text;   -- imagem 96x96 já reduzida pelo app (data URL)
alter table credit_cards add column if not exists color text;  -- cor do selo quando não há logo (ex.: #1e293b)
