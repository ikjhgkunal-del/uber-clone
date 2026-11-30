ALTER TABLE drivers.vehicles ADD COLUMN vehicle_type varchar(12) NOT NULL DEFAULT 'car';
UPDATE drivers.vehicles SET vehicle_type='xl' WHERE seats>=6;
ALTER TABLE drivers.vehicles ADD CONSTRAINT vehicle_category CHECK(vehicle_type IN ('car','sedan','xl','auto','bike'));
ALTER TABLE drivers.vehicles ADD CONSTRAINT vehicle_category_capacity CHECK(
 (vehicle_type NOT IN ('bike','auto','xl')) OR
 (vehicle_type='bike' AND seats=1) OR
 (vehicle_type='auto' AND seats<=3) OR
 (vehicle_type='xl' AND seats>=6)
);
