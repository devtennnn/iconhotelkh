-- Check-out amounts at the Second rate. The server fills both columns from
-- the booking's stored rates and sends each account only the one it may see.
ALTER TABLE log ADD COLUMN second_amount INTEGER;
