DELETE FROM streamers s
WHERE NOT EXISTS (
  SELECT 1 FROM clips c WHERE c.broadcaster_id = s.external_broadcaster_id
);
