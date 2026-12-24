-- A booking reaches the Second view only once an admin approves it.
-- Bookings made from the Second view are approved when they are made.
ALTER TABLE bookings ADD COLUMN approved INTEGER NOT NULL DEFAULT 0;
