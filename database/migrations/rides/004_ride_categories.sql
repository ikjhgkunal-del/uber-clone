ALTER TABLE rides.quotes ADD COLUMN ride_type varchar(12) NOT NULL DEFAULT 'car' CHECK(ride_type IN ('car','sedan','xl','auto','bike'));
ALTER TABLE rides.rides ADD COLUMN ride_type varchar(12) NOT NULL DEFAULT 'car' CHECK(ride_type IN ('car','sedan','xl','auto','bike'));
ALTER TABLE rides.quotes DROP CONSTRAINT quotes_passengers_check;
ALTER TABLE rides.rides DROP CONSTRAINT rides_passengers_check;
ALTER TABLE rides.quotes ADD CONSTRAINT quotes_passengers_check CHECK(passengers BETWEEN 1 AND 6);
ALTER TABLE rides.rides ADD CONSTRAINT rides_passengers_check CHECK(passengers BETWEEN 1 AND 6);
ALTER TABLE rides.quotes ADD CONSTRAINT quote_category_capacity CHECK(passengers <= CASE ride_type WHEN 'bike' THEN 1 WHEN 'auto' THEN 3 WHEN 'xl' THEN 6 ELSE 4 END);
ALTER TABLE rides.rides ADD CONSTRAINT ride_category_capacity CHECK(passengers <= CASE ride_type WHEN 'bike' THEN 1 WHEN 'auto' THEN 3 WHEN 'xl' THEN 6 ELSE 4 END);
