-- Add variable organizers JSON array column to organizations
ALTER TABLE organizations ADD COLUMN organizers_json TEXT;

UPDATE organizations
SET organizers_json = '["Mikey","Ivory","Josh"]'
WHERE id = 'hotshots' AND (organizers_json IS NULL OR organizers_json = '');
