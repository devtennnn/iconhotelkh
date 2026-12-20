-- A payment taken in riel keeps the riel received; amount stays the USD
-- equivalent in cents (at the hotel's riel rate when it was taken), so
-- every total keeps adding up in dollars.
ALTER TABLE payments ADD COLUMN riel INTEGER;
