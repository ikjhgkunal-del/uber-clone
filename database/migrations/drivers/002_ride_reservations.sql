ALTER TABLE drivers.driver_profiles ADD COLUMN active_ride_id uuid;
ALTER TABLE drivers.driver_profiles ADD COLUMN reserved_at timestamptz;
CREATE UNIQUE INDEX unique_ride_reservation ON drivers.driver_profiles(active_ride_id) WHERE active_ride_id IS NOT NULL;
